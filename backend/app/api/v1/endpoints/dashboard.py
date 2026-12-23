from pathlib import Path
from typing import Any
from fastapi import APIRouter, Depends
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import func, or_, select, text
from sqlalchemy.orm import load_only, selectinload
from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
import uuid
from fastapi import HTTPException
from alembic.config import Config
from alembic.script import ScriptDirectory

from app.core.database import get_db
from app.core import auth
from app.services.merchant_onboarding import merchant_onboarding
from app.models.user import User
from app.models.product import Product
from app.models.company import Company
from app.models.sale import Sale, SaleStatus, SaleItem
from app.models.inventory import Inventory
from app.models.invoice import Invoice, InvoiceStatus, InvoiceType
from app.models.branch import Branch
from app.core.permissions import PermissionChecker
from app.schemas import dashboard as schemas

router = APIRouter()

@router.get("/onboarding")
async def get_merchant_onboarding(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    if not current_user.company_id:
        raise HTTPException(status_code=403, detail="Selecciona una empresa")
    return await merchant_onboarding(db, current_user)

@router.get("/", response_model=schemas.DashboardStats)
async def get_dashboard_stats(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("view_dashboard")),
    date_from: date | None = None,
    date_to: date | None = None,
    branch_id: uuid.UUID | None = None,
) -> Any:
    """
    Get statistics for the dashboard.
    Optional filters: date_from, date_to (ISO format), branch_id (UUID).
    """
    
    if date_from and date_to and date_from > date_to:
        raise HTTPException(status_code=422, detail="La fecha inicial no puede ser posterior a la fecha final")
    company = await db.get(Company, current_user.company_id) if (date_from or date_to) and current_user.company_id else None
    try:
        company_zone = ZoneInfo(getattr(company, "timezone", None) or "America/Bogota")
    except ZoneInfoNotFoundError:
        company_zone = ZoneInfo("UTC")

    def local_day_start_utc(day: date) -> datetime:
        return datetime.combine(day, datetime.min.time(), tzinfo=company_zone).astimezone(timezone.utc).replace(tzinfo=None)

    parsed_date_from = local_day_start_utc(date_from) if date_from else None
    parsed_date_to = local_day_start_utc(date_to + timedelta(days=1)) if date_to else None

    role_permissions = getattr(getattr(current_user, "role", None), "permissions", None) or {}
    has_all_company_permissions = bool(role_permissions.get("all"))
    is_superuser = bool(getattr(current_user, "is_superuser", False))

    def has_permission(permission: str) -> bool:
        return is_superuser or has_all_company_permissions or bool(role_permissions.get(permission))

    can_view_users = has_permission("manage_users")
    can_view_products = has_permission("view_products") or has_permission("manage_inventory")
    can_view_sales = has_permission("view_sales") or has_permission("manage_sales")
    can_view_reports = has_permission("view_reports")
    can_view_sales_aggregates = can_view_sales or can_view_reports
    can_view_inventory_alerts = has_permission("view_inventory") or has_permission("manage_inventory")
    can_view_receivables = has_permission("manage_sales") or has_permission("manage_company")
    
    # Helper to apply common sale filters
    def apply_sale_filters(query):
        if parsed_date_from:
            query = query.where(Sale.created_at >= parsed_date_from)
        if parsed_date_to:
            query = query.where(Sale.created_at < parsed_date_to)
        if branch_id:
            query = query.where(Sale.branch_id == branch_id)
        return query

    # 1. Card Metrics
    # Total Users (not filtered by date/branch as it's a count)
    total_users_count = 0
    if can_view_users:
        q_users = select(func.count(User.id)).where(
            User.company_id == current_user.company_id,
            or_(User.role_id.is_not(None), User.is_superuser == True),
        )
        res_users = await db.execute(q_users)
        total_users_count = res_users.scalar() or 0
    
    # Total Products (not filtered by date/branch)
    total_products_count = 0
    if can_view_products:
        q_products = select(func.count(Product.id)).where(Product.company_id == current_user.company_id)
        res_products = await db.execute(q_products)
        total_products_count = res_products.scalar() or 0
    
    # Total Orders (Sales) - filtered
    total_orders_count = 0
    if can_view_sales_aggregates:
        q_sales_count = select(func.count(Sale.id)).where(
            Sale.company_id == current_user.company_id,
            Sale.status.notin_([SaleStatus.DRAFT, SaleStatus.QUOTE, SaleStatus.CANCELLED]),
        )
        q_sales_count = apply_sale_filters(q_sales_count)
        res_sales_count = await db.execute(q_sales_count)
        total_orders_count = res_sales_count.scalar() or 0
    
    # Total Revenue - filtered
    total_revenue = 0.0
    currency_symbol = "$"
    prior_orders_count: int | None = None
    prior_revenue: float | None = None
    if can_view_sales_aggregates:
        q_revenue = select(func.sum(Sale.total)).where(
            Sale.company_id == current_user.company_id,
            Sale.status.notin_([SaleStatus.DRAFT, SaleStatus.QUOTE, SaleStatus.CANCELLED])
        )
        q_revenue = apply_sale_filters(q_revenue)
        res_revenue = await db.execute(q_revenue)
        total_revenue = res_revenue.scalar() or 0.0

        if date_from and date_to:
            period_days = (date_to - date_from).days + 1
            previous_start = date_from - timedelta(days=period_days)
            q_previous = select(
                func.count(Sale.id), func.coalesce(func.sum(Sale.total), 0.0)
            ).where(
                Sale.company_id == current_user.company_id,
                Sale.status.notin_([SaleStatus.DRAFT, SaleStatus.QUOTE, SaleStatus.CANCELLED]),
                Sale.created_at >= local_day_start_utc(previous_start),
                Sale.created_at < local_day_start_utc(date_from),
            )
            if branch_id:
                q_previous = q_previous.where(Sale.branch_id == branch_id)
            prior_orders_count, prior_revenue = (await db.execute(q_previous)).one()
            prior_orders_count = int(prior_orders_count or 0)
            prior_revenue = float(prior_revenue or 0)

        if company is None:
            company = await db.get(Company, current_user.company_id)
        currency_symbol = company.currency_symbol if company and company.currency_symbol else "$"
    sale_status_labels = {
        SaleStatus.QUOTE: "Cotización",
        SaleStatus.DRAFT: "Borrador",
        SaleStatus.CONFIRMED: "Confirmado",
        SaleStatus.PICKING: "En preparación",
        SaleStatus.PACKING: "Empacado",
        SaleStatus.DISPATCHED: "Despachado",
        SaleStatus.DELIVERED: "Entregado",
        SaleStatus.COMPLETED: "Completado",
        SaleStatus.CANCELLED: "Cancelado",
    }

    # Construct Cards
    cards = []
    if can_view_users:
        cards.append({
            "title": "Usuarios",
            "amount": str(total_users_count),
            "background": "bg-light-primary",
            "border": "border-primary",
            "icon": "rise",
            "percentage": "",
            "color": "text-primary",
            "number": "Usuarios registrados"
        })
    if can_view_products:
        cards.append({
            "title": "Productos",
            "amount": str(total_products_count),
            "background": "bg-light-primary", 
            "border": "border-primary",
            "icon": "rise",
            "percentage": "",
            "color": "text-primary",
            "number": "Productos en catálogo"
        })
    if can_view_sales_aggregates:
        def compare(current: float, previous: float | None) -> str:
            if previous is None:
                return ""
            if previous == 0:
                return "Nuevo" if current > 0 else "0%"
            change = ((current - previous) / previous) * 100
            return "0%" if abs(change) < 0.5 else f"{change:+.0f}%"

        comparison_text = "vs. período anterior" if prior_orders_count is not None else (
            "Pedidos activos del período" if (parsed_date_from or parsed_date_to) else "Pedidos activos"
        )
        cards.extend([{
            "title": "Pedidos",
            "amount": str(total_orders_count),
            "background": "bg-light-warning",
            "border": "border-warning",
            "icon": "rise",
            "percentage": compare(total_orders_count, prior_orders_count),
            "color": "text-warning",
            "number": comparison_text
        }, {
            "title": "Ingresos",
            "amount": f"{currency_symbol}{total_revenue:,.2f}",
            "background": "bg-light-success",
            "border": "border-success",
            "icon": "rise",
            "percentage": compare(total_revenue, prior_revenue),
            "color": "text-success",
            "number": "vs. período anterior" if prior_revenue is not None else (
                "Ingresos del período" if (parsed_date_from or parsed_date_to) else "Ingresos confirmados"
            )
        }])

    # 2. Recent Orders (Sales) - filtered
    recent_sales = []
    if can_view_sales:
        q_recent_orders = select(Sale).options(
            selectinload(Sale.items)
            .selectinload(SaleItem.product)
            .options(load_only(Product.id, Product.name))
        ).where(
            Sale.company_id == current_user.company_id,
            Sale.status.notin_([SaleStatus.DRAFT, SaleStatus.QUOTE, SaleStatus.CANCELLED]),
        ).order_by(Sale.created_at.desc()).limit(5)
        q_recent_orders = apply_sale_filters(q_recent_orders)
        res_recent = await db.execute(q_recent_orders)
        recent_sales = res_recent.scalars().all()
    
    recent_orders_data = []
    for sale in recent_sales:
        if sale.items and len(sale.items) > 0:
            product_name = sale.items[0].product.name if sale.items[0].product else "Producto Desconocido"
            if len(sale.items) > 1:
                product_name += f" (+{len(sale.items)-1} más)"
        else:
            product_name = "Sin items"
            
        status_color = "text-warning"
        if sale.status == SaleStatus.COMPLETED:
            status_color = "text-success"
        elif sale.status == SaleStatus.CANCELLED:
            status_color = "text-danger"
            
        recent_orders_data.append({
            "id": str(sale.id)[:8],
            "name": product_name,
            "status": sale_status_labels.get(sale.status, sale.status.value),
            "status_type": status_color,
            "quantity": sum(i.quantity for i in sale.items) if sale.items else 0,
            "amount": f"{currency_symbol}{sale.total:,.2f}"
        })

    alerts = []
    if can_view_inventory_alerts:
        low_stock_rows = (
            select(Product.id, Branch.id.label("branch_id"))
            .join(Branch, Branch.company_id == Product.company_id)
            .outerjoin(Inventory, (Inventory.product_id == Product.id) & (Inventory.branch_id == Branch.id) &
                       (Inventory.company_id == current_user.company_id))
            .where(Product.company_id == current_user.company_id, Product.track_inventory.is_(True), Product.min_stock > 0)
            .group_by(Product.id, Branch.id, Product.min_stock)
            .having(func.coalesce(func.sum(Inventory.quantity - Inventory.reserved_quantity), 0.0) <= Product.min_stock)
            .subquery()
        )
        low_stock_query = select(func.count()).select_from(low_stock_rows)
        if branch_id:
            low_stock_query = low_stock_query.where(low_stock_rows.c.branch_id == branch_id)
        low_stock_count = int((await db.scalar(low_stock_query)) or 0)
        if low_stock_count:
            alerts.append({
                "kind": "stock", "title": "Existencias por reponer",
                "detail": f"{low_stock_count} producto(s) están en su mínimo o por debajo.",
                "count": low_stock_count, "route": "/inventory/replenishment",
            })

    if can_view_receivables:
        receivable_query = select(
            func.count(Invoice.id), func.coalesce(func.sum(Invoice.total - Invoice.amount_paid), 0.0)
        ).where(
            Invoice.company_id == current_user.company_id,
            Invoice.type == InvoiceType.SALE,
            Invoice.status.in_([InvoiceStatus.POSTED, InvoiceStatus.PARTIALLY_PAID]),
            Invoice.total > Invoice.amount_paid,
        )
        if branch_id:
            receivable_query = receivable_query.where(Invoice.branch_id == branch_id)
        receivable_count, receivable_total = (await db.execute(receivable_query)).one()
        if int(receivable_count or 0):
            alerts.append({
                "kind": "receivables", "title": "Cartera pendiente",
                "detail": f"{int(receivable_count)} factura(s) · {currency_symbol}{float(receivable_total or 0):,.2f} por cobrar.",
                "count": int(receivable_count), "route": "/invoices",
            })
        
    # 3. Transactions
    transactions_data = []
    for sale in recent_sales[:3]:
        transactions_data.append({
            "background": "text-success bg-light-success" if sale.status == SaleStatus.COMPLETED else "text-warning bg-light-warning",
            "icon": "gift" if sale.status == SaleStatus.COMPLETED else "message",
            "title": f"Pedido #{str(sale.id)[:6]}",
            "time": sale.created_at.strftime("%d %b, %H:%M"),
            "amount": f"{currency_symbol}{sale.total:,.2f}",
            "percentage": ""
        })
        
    # 4. Charts Data. Detail views and aggregate reports have separate access.
    empty_chart = {"categories": [], "series": []}
    monthly_sales_chart = empty_chart
    income_overview_data = empty_chart

    if can_view_sales_aggregates:
    
        # 4a. Income Overview (Weekly Sales - Last 7 days or filtered range)
        today = datetime.now().date()

        chart_start = date_from or (date_to - timedelta(days=6) if date_to else today - timedelta(days=6))
        chart_end = date_to or (date_from + timedelta(days=6) if date_from else today)

        sale_day = func.date(Sale.created_at).label("sale_day")
        q_weekly = select(
            sale_day,
            func.coalesce(func.sum(Sale.total), 0).label("day_total"),
        ).where(
            Sale.company_id == current_user.company_id,
            Sale.created_at >= chart_start,
            Sale.created_at < datetime.combine(chart_end + timedelta(days=1), datetime.min.time()),
            Sale.status.notin_([SaleStatus.DRAFT, SaleStatus.QUOTE, SaleStatus.CANCELLED])
        ).group_by(sale_day)
        if branch_id:
            q_weekly = q_weekly.where(Sale.branch_id == branch_id)
        res_weekly = await db.execute(q_weekly)
        weekly_sales_rows = res_weekly.all()
    
        num_days = (chart_end - chart_start).days + 1
        weekly_map = { (chart_start + timedelta(days=i)): 0.0 for i in range(num_days) }
    
        for sale_day_value, day_total in weekly_sales_rows:
            d = sale_day_value.date() if hasattr(sale_day_value, "date") else sale_day_value
            if d in weekly_map:
                weekly_map[d] += float(day_total or 0)
            
        days_map = {
            "Mon": "Lun", "Tue": "Mar", "Wed": "Mie", "Thu": "Jue", "Fri": "Vie", "Sat": "Sab", "Sun": "Dom"
        }
    
        if num_days <= 7:
            days_labels = [days_map.get(d.strftime("%a"), d.strftime("%a")) for d in weekly_map.keys()]
        else:
            days_labels = [d.strftime("%d/%m") for d in weekly_map.keys()]
        weekly_values = list(weekly_map.values())
    
        income_overview_data = {
            "categories": days_labels,
            "series": [{"name": "Ingresos", "data": weekly_values}]
        }

        # 4b. Monthly sales use the same selected interval as cards and orders.
        monthly_start = date_from or date(date_to.year if date_to else today.year, 1, 1)
        monthly_end = date_to or (date_from if date_from and date_from > today else today)
        month_cursor = date(monthly_start.year, monthly_start.month, 1)
        month_end = date(monthly_end.year, monthly_end.month, 1)
        month_keys: list[tuple[int, int]] = []
        while month_cursor <= month_end:
            month_keys.append((month_cursor.year, month_cursor.month))
            month_cursor = date(month_cursor.year + (month_cursor.month == 12), month_cursor.month % 12 + 1, 1)

        sale_month = func.extract("month", Sale.created_at).label("sale_month")
        sale_year = func.extract("year", Sale.created_at).label("sale_year")
        q_monthly = select(
            sale_year,
            sale_month,
            func.coalesce(func.sum(Sale.total), 0).label("month_total"),
        ).where(
            Sale.company_id == current_user.company_id,
            Sale.created_at >= local_day_start_utc(monthly_start),
            Sale.created_at < local_day_start_utc(monthly_end + timedelta(days=1)),
            Sale.status.notin_([SaleStatus.DRAFT, SaleStatus.QUOTE, SaleStatus.CANCELLED])
        ).group_by(sale_year, sale_month)
        if branch_id:
            q_monthly = q_monthly.where(Sale.branch_id == branch_id)
        res_monthly = await db.execute(q_monthly)
        monthly_sales_rows = res_monthly.all()
    
        monthly_map = {key: 0.0 for key in month_keys}
        for sale_year_value, sale_month_value, month_total in monthly_sales_rows:
            key = (int(sale_year_value), int(sale_month_value))
            if key in monthly_map:
                monthly_map[key] += float(month_total or 0)

        month_names = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"]
        multi_year = len({year for year, _month in month_keys}) > 1
        monthly_labels = [f"{month_names[month - 1]} {str(year)[-2:]}" if multi_year else month_names[month - 1] for year, month in month_keys]
        monthly_values = [monthly_map[key] for key in month_keys]
    
        monthly_sales_chart = {
            "categories": monthly_labels,
            "series": [
                {"name": "Ingresos", "data": monthly_values},
            ]
        }
    
    return {
        "cards": cards,
        "recent_orders": recent_orders_data,
        "transactions": transactions_data,
        "monthly_sales": monthly_sales_chart,
        "income_overview": income_overview_data,
        "alerts": alerts,
    }


@router.get("/health", response_model=schemas.DashboardHealth)
async def get_dashboard_health(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_company")),
) -> Any:
    _ = current_user
    checked_at = datetime.utcnow()

    db_ok = False
    db_message = None
    current_revision = None

    try:
        await db.execute(text("SELECT 1"))
        db_ok = True
    except Exception as exc:  # pragma: no cover
        db_message = str(exc)

    if db_ok:
        try:
            revision_row = await db.execute(text("SELECT version_num FROM alembic_version LIMIT 1"))
            current_revision = revision_row.scalar_one_or_none()
        except Exception as exc:  # pragma: no cover
            db_message = str(exc)

    expected_head = None
    try:
        backend_root = Path(__file__).resolve().parents[4]
        alembic_ini = backend_root / "alembic.ini"
        if alembic_ini.exists():
            config = Config(str(alembic_ini))
            config.set_main_option("script_location", str(backend_root / "alembic"))
            script = ScriptDirectory.from_config(config)
            expected_head = script.get_current_head()
    except Exception:
        expected_head = None

    migration_up_to_date = None
    if current_revision and expected_head:
        migration_up_to_date = current_revision == expected_head

    return {
        "backend_ok": True,
        "db_ok": db_ok,
        "db_message": db_message,
        "current_revision": current_revision,
        "expected_head": expected_head,
        "migration_up_to_date": migration_up_to_date,
        "checked_at": checked_at,
    }
