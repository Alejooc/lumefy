from typing import Any, List
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import and_, cast, func, or_, select, String
from sqlalchemy.orm import selectinload

from app.core.database import get_db
from app.models.sale import Sale, SaleItem, SaleStatus, Payment
from app.models.audit import AuditLog
from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement, MovementType
from app.services.outbox import enqueue_outbox_event
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.branch import Branch
from app.models.warehouse import Warehouse
from app.models.client import Client
from app.models.pricelist import PriceList
from app.models.logistics import SalePackage, SalePackageItem
from app.models.user import User
from app.models.storefront import StorefrontOrder
from app.core.permissions import PermissionChecker
from app.core.audit import log_sale_event
from app.services.inventory_consumption import consume_fifo_lots
from app.services.sale_lifecycle import is_generic_sale_transition_allowed
from app.services.pricing import load_price_list_context, resolve_price
from app.services.storefront_tracking import enqueue_storefront_purchase_tracking
from app.services.payment_requests import check_payment_request, remember_payment
from app.schemas import sale as schemas
import uuid
from datetime import datetime, timezone
from sqlalchemy import delete

router = APIRouter()


@router.post("/price-preview", response_model=schemas.SalePricePreviewResponse)
async def sale_price_preview(
    *, db: AsyncSession = Depends(get_db), payload: schemas.SalePricePreviewRequest,
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """Preview the same client price list and resolver used when a sale is written."""
    if not payload.items:
        return {"price_list_id": None, "items": []}
    price_list_id = None
    if payload.client_id:
        client = await db.scalar(select(Client).where(
            Client.id == payload.client_id, Client.company_id == current_user.company_id
        ))
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado")
        price_list_id = client.price_list_id
    if price_list_id:
        active_list = await db.scalar(select(PriceList.id).where(
            PriceList.id == price_list_id,
            PriceList.company_id == current_user.company_id,
            PriceList.type == "SALE",
            PriceList.is_active.is_(True),
            PriceList.active.is_(True),
        ))
        if not active_list:
            raise HTTPException(status_code=400, detail="La lista de precios de venta del cliente no está activa")
    product_ids = list({item.product_id for item in payload.items})
    result = await db.execute(select(Product).options(selectinload(Product.variants)).where(
        Product.id.in_(product_ids), Product.company_id == current_user.company_id, Product.is_active.is_(True)
    ))
    products = {product.id: product for product in result.scalars().all()}
    if len(products) != len(product_ids):
        raise HTTPException(status_code=404, detail="Uno o más productos no pertenecen a la empresa")
    context = await load_price_list_context(db, price_list_id, product_ids, current_user.company_id)
    items = []
    for item in payload.items:
        product = products[item.product_id]
        variant = next((value for value in product.variants if value.id == item.variant_id), None) if item.variant_id else None
        if item.variant_id and variant is None:
            raise HTTPException(status_code=400, detail="La variante no pertenece al producto")
        items.append({"product_id": item.product_id, "variant_id": item.variant_id,
                      "price": resolve_price(context, product, variant)})
    return {"price_list_id": price_list_id, "items": items}


@router.get("/availability", response_model=List[schemas.SaleInventoryAvailability])
async def sale_inventory_availability(
    *, db: AsyncSession = Depends(get_db), branch_id: uuid.UUID, product_id: uuid.UUID,
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """Read sellable availability from the same default active warehouse used on creation/confirmation."""
    branch_exists = await db.scalar(select(Branch.id).where(
        Branch.id == branch_id, Branch.company_id == current_user.company_id
    ))
    product = await db.scalar(select(Product).options(selectinload(Product.variants)).where(
        Product.id == product_id, Product.company_id == current_user.company_id, Product.is_active.is_(True)
    ))
    if not branch_exists or not product:
        raise HTTPException(status_code=404, detail="Producto o sucursal no encontrados")
    warehouse = await db.scalar(select(Warehouse).where(
        Warehouse.branch_id == branch_id, Warehouse.is_active.is_(True)
    ).order_by(Warehouse.is_default.desc(), Warehouse.name))
    variants = product.variants or [None]
    if not product.track_inventory:
        return [schemas.SaleInventoryAvailability(
            branch_id=branch_id, warehouse_id=warehouse.id if warehouse else None, product_id=product_id,
            warehouse_name=warehouse.name if warehouse else None,
            variant_id=variant.id if variant else None, track_inventory=False, state="NOT_TRACKED",
        ) for variant in variants]
    inventory_result = await db.execute(select(Inventory).where(
        Inventory.company_id == current_user.company_id, Inventory.branch_id == branch_id,
        Inventory.warehouse_id == (warehouse.id if warehouse else None), Inventory.product_id == product_id,
    ))
    balances = {row.variant_id: row for row in inventory_result.scalars().all()}
    return [schemas.SaleInventoryAvailability(
        branch_id=branch_id, warehouse_id=warehouse.id if warehouse else None, product_id=product_id,
        warehouse_name=warehouse.name if warehouse else None,
        variant_id=variant.id if variant else None, track_inventory=True,
        available_quantity=max(0, float((balances.get(variant.id if variant else None).quantity or 0) -
                                           (balances.get(variant.id if variant else None).reserved_quantity or 0)))
        if balances.get(variant.id if variant else None) else 0,
        state="AVAILABLE" if warehouse else "NO_WAREHOUSE",
    ) for variant in variants]


def _prepare_sale_for_response(sale: Sale | None) -> Sale | None:
    """Keep storefront checkout metadata out of the generic sale notes field."""
    if sale is None:
        return None
    storefront_order = sale.__dict__.get("storefront_order")
    if storefront_order:
        # New orders store this directly in StorefrontOrder. This also keeps
        # legacy ecommerce notes from leaking into the admin UI.
        sale.notes = storefront_order.buyer_note
    return sale


async def _validate_sale_relations(db: AsyncSession, sale_in: schemas.SaleCreate, company_id: uuid.UUID) -> None:
    if not sale_in.items:
        raise HTTPException(status_code=400, detail="La venta debe incluir al menos un producto")

    branch_result = await db.execute(
        select(Branch.id).where(Branch.id == sale_in.branch_id, Branch.company_id == company_id)
    )
    if not branch_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Sucursal no encontrada")

    client = None
    if sale_in.client_id:
        client_result = await db.execute(
            select(Client.id, Client.price_list_id).where(Client.id == sale_in.client_id, Client.company_id == company_id)
        )
        client = client_result.first()
        if not client:
            raise HTTPException(status_code=404, detail="Cliente no encontrado")

    effective_price_list_id = sale_in.price_list_id
    if effective_price_list_id is None and sale_in.client_id and client:
        effective_price_list_id = client.price_list_id
    if effective_price_list_id:
        price_list_exists = await db.scalar(
            select(PriceList.id).where(
                PriceList.id == effective_price_list_id,
                PriceList.company_id == company_id,
                PriceList.type == "SALE",
                PriceList.is_active.is_(True),
                PriceList.active.is_(True),
            )
        )
        if not price_list_exists:
            raise HTTPException(status_code=400, detail="La lista de precios de venta no está activa o no pertenece a la empresa")

    product_ids = {item.product_id for item in sale_in.items}
    product_result = await db.execute(
        select(Product).options(selectinload(Product.variants)).where(Product.id.in_(product_ids), Product.company_id == company_id)
    )
    products = {product.id: product for product in product_result.scalars().all()}
    if len(products) != len(product_ids):
        raise HTTPException(status_code=404, detail="Uno o más productos no pertenecen a la empresa")
    for item in sale_in.items:
        product = products[item.product_id]
        if product.variants and not item.variant_id:
            raise HTTPException(status_code=400, detail=f"Selecciona una variante para '{product.name}'")
        if item.variant_id and not any(variant.id == item.variant_id for variant in product.variants):
            raise HTTPException(status_code=400, detail=f"La variante no pertenece a '{product.name}'")

def _apply_sale_filters(query, *, company_id, status=None, client_id=None, branch_id=None,
                        actionable_only=False, storefront_id=None, online_only=False,
                        payment_status=None, payment_provider=None, search=None):
    if status:
        query = query.where(Sale.status == status)
    if branch_id:
        query = query.where(Sale.branch_id == branch_id)
    if actionable_only:
        query = query.where(Sale.status.notin_([
            SaleStatus.DRAFT, SaleStatus.QUOTE, SaleStatus.CANCELLED, SaleStatus.COMPLETED
        ]))
    if client_id:
        query = query.where(Sale.client_id == uuid.UUID(str(client_id)))
    if online_only:
        query = query.where(Sale.storefront_order.has())
    if storefront_id:
        query = query.where(Sale.storefront_order.has(StorefrontOrder.storefront_id == storefront_id))
    if payment_status:
        query = query.where(
            Sale.storefront_order.has(func.lower(StorefrontOrder.payment_status) == payment_status.strip().lower())
        )
    if payment_provider:
        query = query.where(
            Sale.storefront_order.has(func.lower(StorefrontOrder.payment_provider) == payment_provider.strip().lower())
        )
    search_term = (search or "").strip()
    if search_term:
        query = query.where(or_(
            cast(Sale.id, String).istartswith(search_term, autoescape=True),
            cast(Sale.created_at, String).icontains(search_term, autoescape=True),
            func.to_char(Sale.created_at, "DD/MM/YYYY").icontains(search_term, autoescape=True),
            Sale.branch.has(and_(Branch.company_id == company_id, Branch.name.icontains(search_term, autoescape=True))),
            Sale.client.has(and_(Client.company_id == company_id, Client.name.icontains(search_term, autoescape=True))),
            Sale.storefront_order.has(and_(or_(StorefrontOrder.company_id == company_id, StorefrontOrder.company_id.is_(None)), or_(
                StorefrontOrder.customer_name.icontains(search_term, autoescape=True),
                StorefrontOrder.customer_email.icontains(search_term, autoescape=True),
            ))),
        ))
    return query



@router.get("/", response_model=List[schemas.SaleSummary])
async def read_sales(
    db: AsyncSession = Depends(get_db),
    skip: int = 0,
    limit: int = 100,
    status: str = None,
    client_id: uuid.UUID | None = None,
    branch_id: uuid.UUID | None = None,
    actionable_only: bool = False,
    storefront_id: uuid.UUID | None = None,
    online_only: bool = False,
    payment_status: str | None = None,
    payment_provider: str | None = None,
    search: str | None = Query(default=None, max_length=120),
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """
    Retrieve sales orders.
    """
    query = select(Sale).options(
        selectinload(Sale.client),
        selectinload(Sale.user),
        selectinload(Sale.branch),
        selectinload(Sale.storefront_order).selectinload(StorefrontOrder.storefront),
    ).where(
        Sale.company_id == current_user.company_id
    ).offset(skip).limit(limit).order_by(Sale.created_at.desc(), Sale.id.desc())
         
    query = _apply_sale_filters(query, company_id=current_user.company_id, status=status, client_id=client_id,
        branch_id=branch_id, actionable_only=actionable_only, storefront_id=storefront_id, online_only=online_only,
        payment_status=payment_status, payment_provider=payment_provider, search=search)
        
    result = await db.execute(query)
    sales = result.scalars().all()
    return [_prepare_sale_for_response(sale) for sale in sales]

@router.get("/export")
async def export_sales(
    db: AsyncSession = Depends(get_db),
    format: str = "excel",
    status: str = None,
    date_from: str = None,
    date_to: str = None,
    storefront_id: uuid.UUID | None = None,
    online_only: bool = False,
    payment_status: str | None = None,
    payment_provider: str | None = None,
    branch_id: uuid.UUID | None = None,
    actionable_only: bool = False,
    search: str | None = Query(default=None, max_length=120),
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """Export sales to Excel or CSV."""
    from app.services.export_service import ExportService

    query = select(Sale).options(
        selectinload(Sale.client),
        selectinload(Sale.user),
        selectinload(Sale.branch),
        selectinload(Sale.storefront_order).selectinload(StorefrontOrder.storefront),
    ).where(Sale.company_id == current_user.company_id).order_by(Sale.created_at.desc(), Sale.id.desc())

    if date_from:
        query = query.where(Sale.created_at >= datetime.fromisoformat(date_from))
    if date_to:
        query = query.where(Sale.created_at <= datetime.fromisoformat(date_to))
    query = _apply_sale_filters(query, company_id=current_user.company_id, status=status, branch_id=branch_id,
        actionable_only=actionable_only, storefront_id=storefront_id, online_only=online_only,
        payment_status=payment_status, payment_provider=payment_provider, search=search)

    result = await db.execute(query)
    sales = result.scalars().all()

    columns = {
        "order_number": "# Orden",
        "created_at": "Fecha",
        "client_name": "Cliente",
        "branch_name": "Sucursal",
        "status": "Estado",
        "subtotal": "Subtotal",
        "tax_amount": "Impuesto",
        "total": "Total",
        "user_name": "Vendedor",
    }

    rows = []
    for s in sales:
        rows.append({
            "order_number": str(s.id),
            "created_at": s.created_at.strftime("%Y-%m-%d %H:%M") if s.created_at else "",
            "client_name": s.client.name if s.client else (s.storefront_order.customer_name if s.storefront_order else "Consumidor Final"),
            "branch_name": s.branch.name if s.branch else "",
            "status": s.status.value if s.status else "",
            "subtotal": float(s.subtotal) if s.subtotal else 0,
            "tax_amount": float(s.tax or 0),
            "total": float(s.total) if s.total else 0,
            "user_name": s.user.full_name if s.user else "",
        })

    if format == "csv":
        return ExportService.to_csv_response(rows, columns, filename="ventas")
    return ExportService.to_excel_response(rows, columns, filename="ventas")


@router.get("/{id}/timeline", response_model=List[schemas.SaleTimelineEvent])
async def read_sale_timeline(
    *,
    db: AsyncSession = Depends(get_db),
    id: uuid.UUID,
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """Return chronological business and payment events for a sale."""
    sale_exists = await db.scalar(
        select(Sale.id).where(Sale.id == id, Sale.company_id == current_user.company_id)
    )
    if not sale_exists:
        raise HTTPException(status_code=404, detail="Sale not found")

    result = await db.execute(
        select(AuditLog)
        .where(
            AuditLog.company_id == current_user.company_id,
            AuditLog.entity_type == "Sale",
            AuditLog.entity_id == str(id),
        )
        .order_by(AuditLog.created_at.asc())
    )
    events = []
    for event in result.scalars().all():
        details = event.details or {}
        events.append({
            "id": event.id,
            "event_type": details.get("event_type") or event.action,
            "title": details.get("title") or event.action,
            "description": details.get("description"),
            "status": details.get("status") or "info",
            "provider": details.get("provider"),
            "reference": details.get("reference"),
            "metadata": details.get("metadata") or {},
            "actor_type": details.get("actor_type") or ("user" if event.user_id else "system"),
            "created_at": event.created_at,
        })
    return events

@router.get("/{id}", response_model=schemas.Sale)
async def read_sale(
    *,
    db: AsyncSession = Depends(get_db),
    id: uuid.UUID,
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """
    Get sale by ID.
    """
    query = select(Sale).options(
        selectinload(Sale.items).selectinload(SaleItem.product).options(
            selectinload(Product.images),
            selectinload(Product.variants),
            selectinload(Product.brand),
            selectinload(Product.unit_of_measure),
            selectinload(Product.purchase_uom),
            selectinload(Product.category)
        ),
        selectinload(Sale.items).selectinload(SaleItem.variant),
        selectinload(Sale.payments),
        selectinload(Sale.client),
        selectinload(Sale.user),
        selectinload(Sale.branch),
        selectinload(Sale.storefront_order)
    ).where(
        Sale.id == id,
        Sale.company_id == current_user.company_id
    )
    
    result = await db.execute(query)
    sale = result.scalars().first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")
    return _prepare_sale_for_response(sale)

@router.post("/", response_model=schemas.Sale)
async def create_sale(
    *,
    db: AsyncSession = Depends(get_db),
    sale_in: schemas.SaleCreate,
    idempotency_key: uuid.UUID | None = Header(default=None, alias="Idempotency-Key"),
    current_user: User = Depends(PermissionChecker("create_sales")),
) -> Any:
    """
    Create a new Sale (Quote or Order).
    Does NOT affect inventory immediately unless status is CONFIRMED (which shouldn't be initial status usually).
    """
    try:
        request_hash, previous_sale_id = await check_payment_request(
            db, current_user.company_id, "sales.create", idempotency_key,
            sale_in.model_dump(mode="json"),
        )
        if previous_sale_id:
            return await read_sale(db=db, id=previous_sale_id, current_user=current_user)
        await _validate_sale_relations(db, sale_in, current_user.company_id)

        effective_price_list_id = sale_in.price_list_id
        if effective_price_list_id is None and sale_in.client_id:
            effective_price_list_id = await db.scalar(
                select(Client.price_list_id).where(
                    Client.id == sale_in.client_id,
                    Client.company_id == current_user.company_id,
                )
            )

        initial_status = SaleStatus(sale_in.status or SaleStatus.DRAFT)
        if initial_status not in (SaleStatus.DRAFT, SaleStatus.QUOTE):
            raise HTTPException(status_code=400, detail="Una venta nueva debe iniciar en Borrador o Cotización")

        warehouse = await db.scalar(select(Warehouse).where(
            Warehouse.branch_id == sale_in.branch_id,
            Warehouse.is_active.is_(True),
        ).order_by(Warehouse.is_default.desc(), Warehouse.name))
        if not warehouse:
            raise HTTPException(status_code=400, detail="La sucursal no tiene una bodega activa para la venta")

        # 1. Create Sale Header
        sale = Sale(
            branch_id=sale_in.branch_id,
            warehouse_id=warehouse.id,
            user_id=current_user.id,
            client_id=sale_in.client_id,
            status=initial_status,
            payment_method=sale_in.payment_method,
            notes=sale_in.notes,
            shipping_address=sale_in.shipping_address,
            valid_until=sale_in.valid_until,
            subtotal=0.0,
            tax=0.0,
            discount=0.0,
            total=0.0,
            company_id=current_user.company_id
        )
        db.add(sale)
        await db.flush()

        product_ids = list({item.product_id for item in sale_in.items})
        product_result = await db.execute(
            select(Product).options(selectinload(Product.variants)).where(
                Product.id.in_(product_ids),
                Product.company_id == current_user.company_id,
            )
        )
        products = {product.id: product for product in product_result.scalars().all()}
        pricing_context = await load_price_list_context(
            db,
            effective_price_list_id,
            product_ids,
            current_user.company_id,
        )
        
        total_amount = 0.0
        
        # 2. Process Items
        for item_in in sale_in.items:
            product = products[item_in.product_id]
            variant = next((entry for entry in product.variants if entry.id == item_in.variant_id), None) if item_in.variant_id else None
            effective_price = (
                resolve_price(pricing_context, product, variant)
                if pricing_context.price_list
                else item_in.price
            )
            if item_in.discount > effective_price * item_in.quantity:
                raise HTTPException(status_code=400, detail="El descuento no puede superar el valor del artículo")
            item_total = (effective_price * item_in.quantity) - item_in.discount
            total_amount += item_total
            
            sale_item = SaleItem(
                sale_id=sale.id,
                product_id=item_in.product_id,
                variant_id=item_in.variant_id,
                quantity=item_in.quantity,
                price=effective_price,
                discount=item_in.discount,
                total=item_total
            )
            db.add(sale_item)
            
        # 3. Finalize
        sale.subtotal = total_amount
        sale.total = total_amount # + tax + shipping

        await log_sale_event(
            db,
            sale_id=str(sale.id),
            company_id=str(current_user.company_id),
            event_type="ORDER_CREATED",
            title="Venta creada",
            description="Venta creada desde el panel administrativo.",
            user_id=str(current_user.id),
            occurred_at=sale.created_at.replace(tzinfo=timezone.utc) if sale.created_at.tzinfo is None else sale.created_at,
        )
        remember_payment(db, current_user.company_id, "sales.create", idempotency_key, request_hash, sale.id)
        
        # Las cuentas por cobrar se generan al contabilizar una factura. Una
        # orden comercial por sí sola no debe modificar el saldo del cliente.

        await db.commit()

        
        # --- Notification Trigger ---
        from app.models.notification import Notification
        from app.models.notification_template import NotificationTemplate
        from app.schemas.notification import NotificationType
        
        # 1. Get Template
        template_result = await db.execute(select(NotificationTemplate).where(NotificationTemplate.code == 'NEW_SALE'))
        template = template_result.scalars().first()
        
        if template and template.is_active:
            # 2. Notify all users in the company
            company_users_result = await db.execute(
                select(User).where(
                    User.company_id == current_user.company_id,
                    User.is_active == True,
                    or_(User.role_id.is_not(None), User.is_superuser == True),
                )
            )
            company_users = company_users_result.scalars().all()
            
            # 3. Format Message
            title = template.title_template.format(order_id=str(sale.id)[:8])
            message = template.body_template.format(
                order_id=str(sale.id)[:8],
                amount=f"{sale.total:,.2f}",
                user_name=current_user.full_name or current_user.email
            )
            
            for user in company_users:
                notification = Notification(
                    user_id=user.id,
                    type=template.type, # Use template type
                    title=title,
                    message=message,
                    link=f"/sales/view/{sale.id}"
                )
                db.add(notification)
            await db.commit()
        # ----------------------------
        
        # Eager load for response
        query = select(Sale).options(
            selectinload(Sale.items).selectinload(SaleItem.product).options(
                selectinload(Product.images),
                selectinload(Product.variants),
                selectinload(Product.brand),
                selectinload(Product.unit_of_measure),
                selectinload(Product.purchase_uom),
                selectinload(Product.category)
            ),
            selectinload(Sale.items).selectinload(SaleItem.variant),
            selectinload(Sale.payments),
            selectinload(Sale.client),
            selectinload(Sale.user),
            selectinload(Sale.branch)
        ).where(Sale.id == sale.id)
        
        result = await db.execute(query)
        return result.scalars().first()

    except HTTPException:
        await db.rollback()
        raise
    except (TypeError, ValueError) as e:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(e))


@router.put("/{id}", response_model=schemas.Sale)
async def update_sale(
    *,
    db: AsyncSession = Depends(get_db),
    id: uuid.UUID,
    sale_in: schemas.SaleUpdate,
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> Any:
    """Edit a draft or quote atomically; confirmed/paid/imported orders are immutable here."""
    try:
        result = await db.execute(
            select(Sale)
            .options(selectinload(Sale.items), selectinload(Sale.payments), selectinload(Sale.storefront_order))
            .where(Sale.id == id, Sale.company_id == current_user.company_id)
            .with_for_update()
        )
        sale = result.scalars().first()
        if not sale:
            raise HTTPException(status_code=404, detail="Venta no encontrada")
        if sale.status not in (SaleStatus.DRAFT, SaleStatus.QUOTE) or sale.storefront_order or sale.payments:
            raise HTTPException(status_code=409, detail="Solo se pueden editar borradores y cotizaciones sin pagos")
        if sale_in.expected_updated_at and sale.updated_at:
            expected = sale_in.expected_updated_at
            actual = sale.updated_at
            if expected.tzinfo is None and actual.tzinfo is not None:
                expected = expected.replace(tzinfo=actual.tzinfo)
            elif actual.tzinfo is None and expected.tzinfo is not None:
                actual = actual.replace(tzinfo=expected.tzinfo)
            if expected != actual:
                raise HTTPException(status_code=409, detail="La venta cambió desde que la abriste. Recarga antes de guardar.")
        await _validate_sale_relations(db, sale_in, current_user.company_id)
        warehouse = await db.scalar(select(Warehouse).where(
            Warehouse.branch_id == sale_in.branch_id, Warehouse.is_active.is_(True)
        ).order_by(Warehouse.is_default.desc(), Warehouse.name))
        if not warehouse:
            raise HTTPException(status_code=400, detail="La sucursal no tiene una bodega activa para la venta")
        effective_price_list_id = sale_in.price_list_id
        if effective_price_list_id is None and sale_in.client_id:
            effective_price_list_id = await db.scalar(select(Client.price_list_id).where(
                Client.id == sale_in.client_id, Client.company_id == current_user.company_id
            ))
        product_ids = list({item.product_id for item in sale_in.items})
        result = await db.execute(select(Product).options(selectinload(Product.variants)).where(
            Product.id.in_(product_ids), Product.company_id == current_user.company_id
        ))
        products = {product.id: product for product in result.scalars().all()}
        context = await load_price_list_context(db, effective_price_list_id, product_ids, current_user.company_id)
        total = 0.0
        for item in sale_in.items:
            product = products[item.product_id]
            variant = next((v for v in product.variants if v.id == item.variant_id), None) if item.variant_id else None
            price = resolve_price(context, product, variant) if context.price_list else item.price
            line_total = price * item.quantity
            if item.discount > line_total:
                raise HTTPException(status_code=400, detail="El descuento no puede superar el valor del artículo")
            total += line_total - item.discount
        await db.execute(delete(SaleItem).where(SaleItem.sale_id == sale.id))
        for item in sale_in.items:
            product = products[item.product_id]
            variant = next((v for v in product.variants if v.id == item.variant_id), None) if item.variant_id else None
            price = resolve_price(context, product, variant) if context.price_list else item.price
            db.add(SaleItem(sale_id=sale.id, product_id=item.product_id, variant_id=item.variant_id,
                            quantity=item.quantity, price=price, discount=item.discount,
                            total=price * item.quantity - item.discount))
        sale.branch_id = sale_in.branch_id
        sale.warehouse_id = warehouse.id
        sale.client_id = sale_in.client_id
        sale.payment_method = sale_in.payment_method
        sale.notes = sale_in.notes
        sale.shipping_address = sale_in.shipping_address
        sale.valid_until = sale_in.valid_until if sale.status == SaleStatus.QUOTE else None
        sale.subtotal = total
        sale.discount = sum(item.discount for item in sale_in.items)
        sale.total = total
        await db.commit()
        refreshed = await db.execute(
            select(Sale).options(
                selectinload(Sale.items).selectinload(SaleItem.product).options(
                    selectinload(Product.images), selectinload(Product.variants), selectinload(Product.brand),
                    selectinload(Product.unit_of_measure), selectinload(Product.purchase_uom), selectinload(Product.category)
                ),
                selectinload(Sale.items).selectinload(SaleItem.variant), selectinload(Sale.payments),
                selectinload(Sale.client), selectinload(Sale.user), selectinload(Sale.branch),
                selectinload(Sale.storefront_order),
            ).where(Sale.id == id, Sale.company_id == current_user.company_id)
            .execution_options(populate_existing=True)
        )
        return _prepare_sale_for_response(refreshed.scalars().first())
    except HTTPException:
        await db.rollback()
        raise
    except (TypeError, ValueError) as exc:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(exc))
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(e))

@router.put("/{id}/status", response_model=schemas.Sale)
async def update_status(
    *,
    db: AsyncSession = Depends(get_db),
    id: uuid.UUID,
    status: str,
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> Any:
    """
    Update Sale status. Handles inventory logic.
    """
    query = select(Sale).options(
        selectinload(Sale.items).selectinload(SaleItem.product).options(
            selectinload(Product.images),
            selectinload(Product.variants),
            selectinload(Product.brand),
            selectinload(Product.unit_of_measure),
            selectinload(Product.purchase_uom),
            selectinload(Product.category)
        ),
        selectinload(Sale.payments),
        selectinload(Sale.client),
        selectinload(Sale.user),
        selectinload(Sale.branch),
        selectinload(Sale.storefront_order)
    ).where(
        Sale.id == id,
        Sale.company_id == current_user.company_id
    ).with_for_update()
    result = await db.execute(query)
    sale = result.scalars().first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")
        
    old_status = sale.status
    try:
        new_status = SaleStatus(status)
    except ValueError:
        raise HTTPException(status_code=400, detail="Estado de venta inválido")
    
    if old_status == new_status:
        return sale

    if old_status == SaleStatus.QUOTE and new_status == SaleStatus.CONFIRMED and sale.valid_until:
        valid_until = sale.valid_until
        if valid_until.tzinfo is None:
            valid_until = valid_until.replace(tzinfo=timezone.utc)
        if valid_until <= datetime.now(timezone.utc):
            raise HTTPException(status_code=409, detail="La cotización venció. Crea una nueva antes de confirmar.")
        
    
    # LOGIC:
    # 1. DRAFT/QUOTE -> CONFIRMED (Reserve Inventory)
    # 2. CONFIRMED -> PICKING
    # 3. PICKING -> PACKING
    # 4. PACKING -> DISPATCHED
    # 5. DISPATCHED -> DELIVERED
    # 6. Pre-dispatch -> CANCELLED (Release reservations)
    
    if not is_generic_sale_transition_allowed(old_status, new_status):
        if new_status in {SaleStatus.DELIVERED, SaleStatus.COMPLETED}:
            raise HTTPException(
                status_code=400,
                detail="Usa la acción de entrega o cierre para registrar evidencia, fecha y pago contraentrega.",
            )
        raise HTTPException(status_code=400, detail=f"Transición no permitida: {old_status.value} a {new_status.value}")

    physical_items = [
        item for item in sale.items
        if not item.product or item.product.product_type != "SERVICE"
    ]
    if new_status == SaleStatus.PACKING:
        incomplete = [item for item in physical_items if item.quantity_picked < item.quantity]
        if incomplete:
            raise HTTPException(
                status_code=400,
                detail="Finaliza el picking de todas las unidades antes de pasar a empaque",
            )

    if new_status == SaleStatus.DISPATCHED:
        packed_result = await db.execute(
            select(
                SalePackageItem.sale_item_id,
                func.coalesce(func.sum(SalePackageItem.quantity), 0),
            )
            .join(SalePackage, SalePackage.id == SalePackageItem.package_id)
            .where(SalePackage.sale_id == sale.id)
            .group_by(SalePackageItem.sale_item_id)
        )
        packed_by_item = {sale_item_id: quantity for sale_item_id, quantity in packed_result.all()}
        incomplete = [
            item for item in physical_items
            if float(packed_by_item.get(item.id, 0)) < item.quantity
        ]
        if incomplete:
            raise HTTPException(
                status_code=400,
                detail="Empaca todas las unidades antes de despachar la orden",
            )

    if new_status == SaleStatus.CONFIRMED and old_status in [SaleStatus.DRAFT, SaleStatus.QUOTE]:
        # Confirmation reserves stock; the physical exit is recorded only on dispatch.
        # This keeps availability accurate without lowering on-hand stock prematurely.
        required_by_product = {}
        for item in sale.items:
            if not item.product or not item.product.track_inventory:
                continue
            key = (item.product_id, item.variant_id)
            required_by_product[key] = required_by_product.get(key, 0.0) + item.quantity

        for (product_id, variant_id), requested_quantity in required_by_product.items():
            product = next(item.product for item in sale.items if item.product_id == product_id)
            inv_result = await db.execute(select(Inventory).where(
                Inventory.product_id == product_id,
                Inventory.branch_id == sale.branch_id,
                Inventory.warehouse_id == sale.warehouse_id,
                Inventory.variant_id == variant_id if variant_id else Inventory.variant_id.is_(None),
            ).with_for_update())
            inventory = inv_result.scalars().first()
            available = (inventory.quantity - inventory.reserved_quantity) if inventory else 0
            if available < requested_quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"Stock insuficiente para confirmar '{product.name}'. Disponible: {available:g}",
                )

        for item in sale.items:
            if item.product and item.product.track_inventory:
                inv_result = await db.execute(select(Inventory).where(
                    Inventory.product_id == item.product_id,
                    Inventory.branch_id == sale.branch_id,
                    Inventory.warehouse_id == sale.warehouse_id,
                    Inventory.variant_id == item.variant_id if item.variant_id else Inventory.variant_id.is_(None),
                ))
                inventory = inv_result.scalars().first()
                # The first pass guarantees that an inventory row and free stock exist.
                inventory.reserved_quantity += item.quantity
                db.add(InventoryMovement(
                    product_id=item.product_id,
                    variant_id=item.variant_id,
                    branch_id=sale.branch_id,
                    warehouse_id=sale.warehouse_id,
                    user_id=current_user.id,
                    type=MovementType.RESERVE,
                    quantity=0.0,
                    previous_stock=inventory.quantity,
                    new_stock=inventory.quantity,
                    unit_cost=inventory.average_cost,
                    reference_id=str(sale.id),
                    reason=f"Reserva de orden de venta ({item.quantity:g} unidades)",
                    company_id=current_user.company_id,
                ))

    elif new_status == SaleStatus.DISPATCHED and old_status == SaleStatus.PACKING:
        # Dispatch is the inventory event: consume the reservation and record kardex.
        for item in sale.items:
            if not item.product or not item.product.track_inventory:
                continue
            inv_result = await db.execute(select(Inventory).where(
                Inventory.product_id == item.product_id,
                Inventory.branch_id == sale.branch_id,
                Inventory.warehouse_id == sale.warehouse_id,
                Inventory.variant_id == item.variant_id if item.variant_id else Inventory.variant_id.is_(None),
            ))
            inventory = inv_result.scalars().first()
            if not inventory or inventory.reserved_quantity < item.quantity or inventory.quantity < item.quantity:
                raise HTTPException(status_code=400, detail=f"La reserva de '{item.product.name}' no está disponible para despachar")
            previous_stock = inventory.quantity
            inventory.reserved_quantity -= item.quantity
            inventory.quantity -= item.quantity
            fifo_unit_cost = await consume_fifo_lots(
                db,
                product=item.product,
                branch_id=sale.branch_id,
                company_id=current_user.company_id,
                quantity=item.quantity,
            )
            db.add(InventoryMovement(
                product_id=item.product_id,
                variant_id=item.variant_id,
                branch_id=sale.branch_id,
                warehouse_id=sale.warehouse_id,
                user_id=current_user.id,
                type=MovementType.OUT,
                quantity=-item.quantity,
                previous_stock=previous_stock,
                new_stock=inventory.quantity,
                unit_cost=fifo_unit_cost if fifo_unit_cost is not None else inventory.average_cost,
                reference_id=str(sale.id),
                reason="Sale Order Dispatched",
                company_id=current_user.company_id,
            ))
                
    elif new_status == SaleStatus.CANCELLED and old_status in [SaleStatus.CONFIRMED, SaleStatus.PICKING, SaleStatus.PACKING]:
        for item in sale.items:
            if item.product and item.product.track_inventory:
                inv_result = await db.execute(select(Inventory).where(
                    Inventory.product_id == item.product_id,
                    Inventory.branch_id == sale.branch_id,
                    Inventory.warehouse_id == sale.warehouse_id,
                    Inventory.variant_id == item.variant_id if item.variant_id else Inventory.variant_id.is_(None),
                ))
                inventory = inv_result.scalars().first()
                
                if not inventory:
                    inventory = Inventory(
                        product_id=item.product_id,
                        variant_id=item.variant_id,
                        branch_id=sale.branch_id,
                        warehouse_id=sale.warehouse_id,
                        quantity=0.0,
                        company_id=current_user.company_id,
                    )
                    db.add(inventory)
                if inventory.reserved_quantity < item.quantity:
                    raise HTTPException(status_code=400, detail=f"La reserva de '{item.product.name}' no puede liberarse")
                else:
                    inventory.reserved_quantity -= item.quantity
                    db.add(InventoryMovement(
                        product_id=item.product_id,
                        variant_id=item.variant_id,
                        branch_id=sale.branch_id,
                        warehouse_id=sale.warehouse_id,
                        user_id=current_user.id,
                        type=MovementType.RELEASE,
                        quantity=0.0,
                        previous_stock=inventory.quantity,
                        new_stock=inventory.quantity,
                        unit_cost=inventory.average_cost,
                        reference_id=str(sale.id),
                        reason=f"Reserva liberada por cancelación ({item.quantity:g} unidades)",
                        company_id=current_user.company_id,
                    ))
    
    sale.status = new_status
    status_titles = {
        SaleStatus.CONFIRMED: "Orden confirmada",
        SaleStatus.PICKING: "Picking iniciado",
        SaleStatus.PACKING: "Orden empacada",
        SaleStatus.DISPATCHED: "Orden despachada",
        SaleStatus.DELIVERED: "Orden entregada",
        SaleStatus.COMPLETED: "Venta completada",
        SaleStatus.CANCELLED: "Orden cancelada",
    }
    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(current_user.company_id),
        event_type="SALE_STATUS_CHANGED",
        title=status_titles.get(new_status, "Estado actualizado"),
        description=f"El estado cambió de {old_status.value} a {new_status.value}.",
        status="warning" if new_status == SaleStatus.CANCELLED else "success",
        metadata={"from": old_status.value, "to": new_status.value},
        user_id=str(current_user.id),
    )
    if new_status == SaleStatus.CONFIRMED:
        enqueue_outbox_event(
            db, event_type="inventory.reserved", aggregate_type="sale", aggregate_id=sale.id,
            company_id=current_user.company_id,
            payload={"sale_id": str(sale.id), "warehouse_id": str(sale.warehouse_id) if sale.warehouse_id else None, "source": "sales"},
        )
    elif new_status == SaleStatus.CANCELLED:
        enqueue_outbox_event(
            db, event_type="inventory.released", aggregate_type="sale", aggregate_id=sale.id,
            company_id=current_user.company_id,
            payload={"sale_id": str(sale.id), "warehouse_id": str(sale.warehouse_id) if sale.warehouse_id else None, "source": "sales"},
        )
    elif new_status == SaleStatus.DISPATCHED:
        enqueue_outbox_event(
            db, event_type="inventory.dispatched", aggregate_type="sale", aggregate_id=sale.id,
            company_id=current_user.company_id,
            payload={"sale_id": str(sale.id), "warehouse_id": str(sale.warehouse_id) if sale.warehouse_id else None, "source": "sales"},
        )
    await db.commit()
    
    # Reload with eager relationships for response
    query = select(Sale).options(
        selectinload(Sale.items).selectinload(SaleItem.product),
        selectinload(Sale.items).selectinload(SaleItem.variant),
        selectinload(Sale.payments),
        selectinload(Sale.client),
        selectinload(Sale.user),
        selectinload(Sale.branch),
        selectinload(Sale.storefront_order),
    ).where(Sale.id == id)
    
    result = await db.execute(query)
    sale = result.scalars().first()
    
    return _prepare_sale_for_response(sale)

@router.delete("/{id}")
async def delete_sale(
    *,
    db: AsyncSession = Depends(get_db),
    id: uuid.UUID,
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> Any:
    """
    Delete a sale. Only DRAFT or QUOTE can be deleted.
    """
    query = select(Sale).options(
        selectinload(Sale.items),
        selectinload(Sale.payments),
    ).where(
        Sale.id == id,
        Sale.company_id == current_user.company_id
    )
    result = await db.execute(query)
    sale = result.scalars().first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")
    
    # Only allow deletion of drafts and quotes (Odoo-style)
    if sale.status not in [SaleStatus.DRAFT, SaleStatus.QUOTE]:
        raise HTTPException(
            status_code=400,
            detail="Solo se pueden eliminar ventas en estado Borrador o Cotización"
        )
    
    # Delete items and payments
    for item in sale.items:
        await db.delete(item)
    for payment in sale.payments:
        await db.delete(payment)
    
    await db.delete(sale)
    await db.commit()
    return {"ok": True, "detail": "Venta eliminada"}


from fastapi.responses import StreamingResponse
from app.services.pdf_service import PDFService

@router.get("/{id}/pdf/{doc_type}")
async def download_pdf(
    *,
    db: AsyncSession = Depends(get_db),
    id: uuid.UUID,
    doc_type: str,
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """
    Download PDF document (invoice, picking, packing).
    """
    if doc_type not in ["invoice", "quote", "picking", "packing"]:
        raise HTTPException(status_code=400, detail="Invalid document type")

    query = select(Sale).options(
        selectinload(Sale.items).selectinload(SaleItem.product).options(
            selectinload(Product.images),
            selectinload(Product.variants),
            selectinload(Product.brand),
            selectinload(Product.unit_of_measure),
            selectinload(Product.purchase_uom),
            selectinload(Product.category)
        ),
        selectinload(Sale.client),
        selectinload(Sale.user),
        selectinload(Sale.branch),
        selectinload(Sale.storefront_order),
    ).where(
        Sale.id == id,
        Sale.company_id == current_user.company_id
    )
    result = await db.execute(query)
    sale = result.scalars().first()
    
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")

    if doc_type == "invoice" and sale.status in (SaleStatus.DRAFT, SaleStatus.QUOTE):
        raise HTTPException(status_code=400, detail="Las cotizaciones y borradores no son facturas")
    if doc_type == "quote" and sale.status != SaleStatus.QUOTE:
        raise HTTPException(status_code=400, detail="El documento de cotización solo está disponible para cotizaciones")

    _prepare_sale_for_response(sale)
        
    # Validation logic
    if doc_type == "picking" and sale.status not in [SaleStatus.CONFIRMED, SaleStatus.PICKING, SaleStatus.PACKING, SaleStatus.DISPATCHED]:
         raise HTTPException(status_code=400, detail="Picking list only available for Confirmed orders")
         
    if doc_type == "packing" and sale.status not in [SaleStatus.PACKING, SaleStatus.DISPATCHED, SaleStatus.DELIVERED]:
         raise HTTPException(status_code=400, detail="Packing list only available for Packed orders")

    from app.models.company import Company
    result = await db.execute(select(Company).where(Company.id == sale.company_id))
    company = result.scalars().first()

    service = PDFService()
    
    if doc_type in ("invoice", "quote"):
        is_quote = doc_type == "quote"
        buffer = service.generate_invoice(sale, company, is_quote=is_quote)
        filename = f"{'Cotizacion' if is_quote else 'Factura'}_{str(sale.id)[:8]}.pdf"
    elif doc_type == "picking":
        buffer = service.generate_picking(sale, company)
        filename = f"Picking_{str(sale.id)[:8]}.pdf"
    elif doc_type == "packing":
        buffer = service.generate_packing(sale, company)
        filename = f"Packing_{str(sale.id)[:8]}.pdf"
        
    return StreamingResponse(
        buffer,
        media_type="application/pdf",
        headers={"Content-Disposition": f"attachment; filename={filename}"}
    )


# ──────────── Delivery & Completion ────────────

@router.post("/{sale_id}/deliver", response_model=schemas.Sale)
async def confirm_delivery(
    *,
    db: AsyncSession = Depends(get_db),
    sale_id: uuid.UUID,
    delivery_in: schemas.DeliveryConfirmation,
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> Any:
    """Confirm delivery of a dispatched sale."""
    result = await db.execute(
        select(Sale).options(
            selectinload(Sale.items).selectinload(SaleItem.product).options(
                selectinload(Product.images),
                selectinload(Product.variants),
                selectinload(Product.brand),
                selectinload(Product.unit_of_measure),
                selectinload(Product.purchase_uom),
                selectinload(Product.category),
            ),
            selectinload(Sale.payments),
            selectinload(Sale.user),
            selectinload(Sale.branch),
            selectinload(Sale.client),
            selectinload(Sale.storefront_order),
        ).where(
            Sale.id == sale_id,
            Sale.company_id == current_user.company_id,
        )
    )
    sale = result.scalars().first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")

    if sale.status != SaleStatus.DISPATCHED:
        raise HTTPException(status_code=400, detail=f"Sale must be DISPATCHED to confirm delivery. Current: {sale.status.value}")

    from datetime import datetime, timezone
    sale.status = SaleStatus.DELIVERED
    sale.delivered_at = datetime.now(timezone.utc)
    sale.delivery_notes = delivery_in.notes
    sale.delivery_evidence_url = delivery_in.evidence_url

    # A delivered cash-on-delivery order represents a collected payment. Keep
    # the financial state separate from fulfillment, but close both states at
    # the point where the delivery is confirmed.
    storefront_order = sale.__dict__.get("storefront_order")
    if storefront_order and storefront_order.payment_provider == "cod":
        previous_payment_status = (storefront_order.payment_status or "pending").lower()
        if previous_payment_status not in {"approved", "approved_partial"}:
            storefront_order.payment_status = "approved"
            cod_payment = next(
                (payment for payment in sale.payments if (payment.method or "").lower() == "cod"),
                None,
            )
            if cod_payment and not cod_payment.reference:
                cod_payment.reference = "cod_delivery"
            await log_sale_event(
                db,
                sale_id=str(sale.id),
                company_id=str(current_user.company_id),
                event_type="PAYMENT_STATUS_UPDATED",
                title="Pago contraentrega recibido",
                description="El pago fue registrado al confirmar la entrega.",
                status="success",
                provider="cod",
                reference=cod_payment.reference if cod_payment else "cod_delivery",
                metadata={"from": previous_payment_status, "to": "approved", "source": "delivery"},
            )
            enqueue_storefront_purchase_tracking(
                db,
                storefront_order,
                sale,
                source="cod_delivery",
                transaction_id="cod_delivery",
            )

    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(current_user.company_id),
        event_type="SALE_STATUS_CHANGED",
        title="Orden entregada",
        description="La entrega fue confirmada desde el panel.",
        status="success",
        metadata={"to": SaleStatus.DELIVERED.value},
        user_id=str(current_user.id),
    )

    await db.commit()
    refreshed = await db.execute(
        select(Sale).options(
            selectinload(Sale.items).selectinload(SaleItem.product),
            selectinload(Sale.payments),
            selectinload(Sale.client),
            selectinload(Sale.user),
            selectinload(Sale.branch),
            selectinload(Sale.storefront_order),
        ).where(Sale.id == sale_id)
    )
    return _prepare_sale_for_response(refreshed.scalars().first())


@router.post("/{sale_id}/complete", response_model=schemas.Sale)
async def complete_sale(
    *,
    db: AsyncSession = Depends(get_db),
    sale_id: uuid.UUID,
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> Any:
    """Mark a delivered sale as completed."""
    result = await db.execute(
        select(Sale).options(
            selectinload(Sale.items).selectinload(SaleItem.product).options(
                selectinload(Product.images),
                selectinload(Product.variants),
                selectinload(Product.brand),
                selectinload(Product.unit_of_measure),
                selectinload(Product.purchase_uom),
                selectinload(Product.category),
            ),
            selectinload(Sale.payments),
            selectinload(Sale.user),
            selectinload(Sale.branch),
            selectinload(Sale.client),
            selectinload(Sale.storefront_order),
        ).where(
            Sale.id == sale_id,
            Sale.company_id == current_user.company_id,
        )
    )
    sale = result.scalars().first()
    if not sale:
        raise HTTPException(status_code=404, detail="Sale not found")

    if sale.status != SaleStatus.DELIVERED:
        raise HTTPException(status_code=400, detail=f"Sale must be DELIVERED to complete. Current: {sale.status.value}")

    storefront_order = sale.__dict__.get("storefront_order")
    if storefront_order and (storefront_order.payment_status or "pending").lower() not in {
        "approved",
        "approved_partial",
    }:
        raise HTTPException(
            status_code=400,
            detail="No se puede cerrar la venta mientras el pago siga pendiente o rechazado",
        )

    from datetime import datetime, timezone
    sale.status = SaleStatus.COMPLETED
    sale.completed_at = datetime.now(timezone.utc)

    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(current_user.company_id),
        event_type="SALE_STATUS_CHANGED",
        title="Venta completada",
        description="La venta fue cerrada desde el panel.",
        status="success",
        metadata={"to": SaleStatus.COMPLETED.value},
        user_id=str(current_user.id),
    )

    await db.commit()
    refreshed = await db.execute(
        select(Sale).options(
            selectinload(Sale.items).selectinload(SaleItem.product),
            selectinload(Sale.payments),
            selectinload(Sale.client),
            selectinload(Sale.user),
            selectinload(Sale.branch),
            selectinload(Sale.storefront_order),
        ).where(Sale.id == sale_id)
    )
    return _prepare_sale_for_response(refreshed.scalars().first())

