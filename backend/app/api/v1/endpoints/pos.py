from typing import Any, List
import json
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, and_, func
from sqlalchemy.orm import selectinload
from sqlalchemy.exc import IntegrityError
import hashlib

from app.core.database import get_db
from app.models.sale import Sale, SaleItem, SaleStatus, Payment
from app.models.branch import Branch
from app.models.product import Product
from app.models.pricelist import PriceList
from app.models.client import Client
from app.models.inventory import Inventory
from app.models.warehouse import Warehouse
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.pos_session import POSSession, POSSessionStatus
from app.models.pos_checkout_request import POSCheckoutRequest
from app.models.user import User
from app.models.category import Category
from app.models.company_app_install import CompanyAppInstall
from app.models.app_definition import AppDefinition
from app.core import auth
from app.core.tenant import get_company_owned
from app.schemas import pos as schemas
from app.services.pricing import load_price_list_context, resolve_price
from app.services.inventory_stock import lock_sale_inventory
import uuid
from datetime import date, datetime, time, timezone

router = APIRouter()

DEFAULT_POS_SETTINGS = {
    "show_sessions_manager": True,
    "session_visibility_scope": "branch",
    "allow_multiple_open_sessions_per_branch": True,
    "allow_enter_other_user_session": False,
    "require_manager_for_void": True,
    "allow_reopen_closed_sessions": True,
    "over_short_alert_threshold": 20.0,
}
AUDIT_MARKER = "[POS_CLOSING_AUDIT]"
REOPEN_MARKER = "[POS_REOPEN_AUDIT]"


def _has_permission(user: User, permission: str) -> bool:
    if user.is_superuser:
        return True
    perms = (user.role.permissions if user.role else None) or {}
    if perms.get("all"):
        return True
    return bool(perms.get(permission))


async def _get_pos_warehouse(db: AsyncSession, branch_id: uuid.UUID, company_id: uuid.UUID) -> Warehouse | None:
    result = await db.execute(
        select(Warehouse).where(
            Warehouse.branch_id == branch_id,
            Warehouse.company_id == company_id,
            Warehouse.is_active.is_(True),
        ).order_by(Warehouse.is_default.desc(), Warehouse.created_at.asc())
    )
    return result.scalars().first()


def _extract_marker_payload(note: str | None, marker: str) -> dict | None:
    if not note:
        return None
    lines = [line.strip() for line in note.splitlines() if line.strip()]
    for line in reversed(lines):
        if not line.startswith(marker):
            continue
        payload = line[len(marker):].strip()
        if not payload:
            return None
        try:
            return json.loads(payload)
        except Exception:
            return None
    return None


def _append_note_marker(note: str | None, marker: str, payload: dict) -> str:
    base_note = (note or "").strip()
    payload_json = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    marker_line = f"{marker} {payload_json}"
    return f"{base_note}\n{marker_line}".strip()


def _pos_checkout_payload_hash(checkout_in: schemas.POSCheckout) -> str:
    canonical = json.dumps(
        checkout_in.model_dump(mode="json", exclude={"idempotency_key"}),
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _resolve_pos_payment_records(
    payment_method: str,
    total_amount: float,
    amount_paid: float,
    payment_splits: list[schemas.POSPaymentSplit] | None,
    cash_received: float | None,
) -> tuple[list[tuple[str, float]], float]:
    """Validate POS tender allocation and return ledger rows plus cash change."""
    if payment_method == "MIXED":
        if not payment_splits or len(payment_splits) != 2:
            raise HTTPException(status_code=400, detail="El pago mixto requiere un monto en efectivo y otro en tarjeta")
        split_by_method = {split.method: split.amount for split in payment_splits}
        if len(split_by_method) != 2 or set(split_by_method) != {"CASH", "CARD"}:
            raise HTTPException(status_code=400, detail="El pago mixto solo puede combinar efectivo y tarjeta")
        cash_amount = split_by_method["CASH"]
        card_amount = split_by_method["CARD"]
        if round(cash_amount + card_amount, 2) != round(total_amount, 2):
            raise HTTPException(status_code=400, detail="Los pagos en efectivo y tarjeta deben sumar el total de la venta")
        if round(amount_paid, 2) != round(total_amount, 2):
            raise HTTPException(status_code=400, detail="El monto aplicado en un pago mixto debe coincidir con el total")
        received = cash_received if cash_received is not None else cash_amount
        if round(received - cash_amount, 2) < 0:
            raise HTTPException(status_code=400, detail="El efectivo recibido no puede ser menor al efectivo aplicado")
        return [("CASH", cash_amount), ("CARD", card_amount)], max(0.0, round(received - cash_amount, 2))

    if payment_splits or cash_received is not None:
        raise HTTPException(status_code=400, detail="El detalle de pagos solo se admite en pagos mixtos")
    if payment_method != "CREDIT" and amount_paid < total_amount:
        raise HTTPException(status_code=400, detail="El monto pagado no puede ser menor al total")
    return [(payment_method, total_amount)], max(0.0, round(amount_paid - total_amount, 2))


async def _existing_pos_checkout_response(
    db: AsyncSession,
    company_id: uuid.UUID,
    idempotency_key: uuid.UUID,
    payload_hash: str,
) -> dict | None:
    existing = await db.scalar(select(POSCheckoutRequest).where(
        POSCheckoutRequest.company_id == company_id,
        POSCheckoutRequest.idempotency_key == idempotency_key,
    ))
    if not existing:
        return None
    if existing.payload_hash != payload_hash:
        raise HTTPException(status_code=409, detail="La clave idempotente ya fue usada con otro contenido")
    if existing.response_payload:
        return existing.response_payload
    raise HTTPException(status_code=409, detail="La solicitud de cobro sigue en proceso")


async def _load_pos_install(
    db: AsyncSession,
    current_user: User,
) -> tuple[CompanyAppInstall, AppDefinition]:
    result = await db.execute(
        select(CompanyAppInstall, AppDefinition).join(AppDefinition).where(
            CompanyAppInstall.company_id == current_user.company_id,
            AppDefinition.slug == "pos_module",
            CompanyAppInstall.is_enabled == True
        )
    )
    row = result.first()
    if not row:
        raise HTTPException(status_code=403, detail="POS Module is not installed for this company.")
    return row


async def _load_pos_settings(
    db: AsyncSession,
    current_user: User,
) -> dict:
    install, app = await _load_pos_install(db, current_user)
    settings: dict = {}
    settings.update(DEFAULT_POS_SETTINGS)
    settings.update(app.default_config or {})
    settings.update(install.settings or {})
    return settings


async def _compute_cash_sales_total(db: AsyncSession, session_id: uuid.UUID) -> float:
    total_result = await db.execute(
        select(func.coalesce(func.sum(Payment.amount), 0.0))
        .join(Sale, Payment.sale_id == Sale.id)
        .where(
            Sale.pos_session_id == session_id,
            Sale.status != SaleStatus.CANCELLED,
            Payment.method == "CASH"
        )
    )
    return float(total_result.scalar() or 0.0)


async def _compute_session_sales_breakdown(db: AsyncSession, session_id: uuid.UUID) -> tuple[float, float, float, int]:
    result = await db.execute(
        select(
            func.coalesce(func.sum(Payment.amount), 0.0).label("total_sales"),
            func.coalesce(func.sum(Payment.amount).filter(Payment.method == "CASH"), 0.0).label("cash_total"),
            func.coalesce(func.sum(Payment.amount).filter(Payment.method == "CARD"), 0.0).label("card_total"),
            func.coalesce(func.sum(Payment.amount).filter(Payment.method == "CREDIT"), 0.0).label("credit_total"),
            func.count(func.distinct(Payment.sale_id)).label("tx_count"),
        )
        .join(Sale, Payment.sale_id == Sale.id)
        .where(
            Sale.pos_session_id == session_id,
            Sale.status != SaleStatus.CANCELLED,
        )
    )
    row = result.one()
    return (
        float(row.total_sales or 0.0),
        float(row.cash_total or 0.0),
        float(row.card_total or 0.0),
        float(row.credit_total or 0.0),
        int(row.tx_count or 0),
    )


def _session_out(session: POSSession, cash_sales_total: float, expected_amount: float | None = None) -> schemas.POSSessionOut:
    expected = expected_amount if expected_amount is not None else session.expected_amount
    return schemas.POSSessionOut(
        id=session.id,
        branch_id=session.branch_id,
        user_id=session.user_id,
        status=schemas.POSSessionStatus(session.status.value if hasattr(session.status, "value") else str(session.status)),
        opened_at=session.opened_at,
        closed_at=session.closed_at,
        opening_amount=session.opening_amount,
        counted_amount=session.counted_amount,
        expected_amount=expected,
        over_short=session.over_short,
        closing_note=session.closing_note,
        cash_sales_total=cash_sales_total
    )

# Dependency to check if POS app is active for company
async def check_pos_app(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user)
):
    if not current_user.company_id:
        raise HTTPException(
            status_code=403,
            detail="Platform administrators cannot access company-scoped operations directly.",
        )
    if not _has_permission(current_user, "create_sales") and not _has_permission(current_user, "manage_sales"):
        raise HTTPException(status_code=403, detail="Se requiere permiso de ventas para usar POS.")
    if not _has_permission(current_user, "pos_access") and not _has_permission(current_user, "manage_sales"):
        raise HTTPException(status_code=403, detail="No tienes acceso POS habilitado en tu rol.")
    install, _app = await _load_pos_install(db, current_user)
    granted_scopes = install.granted_scopes or []
    if granted_scopes and "sales:create" not in granted_scopes:
        raise HTTPException(status_code=403, detail="POS app requires scope 'sales:create'.")
    return current_user


@router.get("/config", response_model=schemas.POSConfigOut)
async def get_pos_config(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    settings = await _load_pos_settings(db, current_user)
    scope_value = str(settings.get("session_visibility_scope") or "branch").lower()
    if scope_value not in {"own", "branch", "company"}:
        scope_value = "branch"
    return schemas.POSConfigOut(
        show_sessions_manager=bool(settings.get("show_sessions_manager", True)),
        session_visibility_scope=schemas.POSSessionVisibilityScope(scope_value),
        allow_multiple_open_sessions_per_branch=bool(settings.get("allow_multiple_open_sessions_per_branch", True)),
        allow_enter_other_user_session=bool(settings.get("allow_enter_other_user_session", False)),
        require_manager_for_void=bool(settings.get("require_manager_for_void", True)),
        allow_reopen_closed_sessions=bool(settings.get("allow_reopen_closed_sessions", True)),
        over_short_alert_threshold=float(settings.get("over_short_alert_threshold", 20.0) or 20.0),
    )


@router.get("/products", response_model=List[schemas.POSProduct])
async def get_pos_products(
    branch_id: uuid.UUID,
    price_list_id: uuid.UUID | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    """
    Optimized endpoint to fetch all products and their stock for the POS interface.
    """
    await get_company_owned(
        db,
        Branch,
        branch_id,
        current_user.company_id,
        "Sucursal no encontrada",
    )
    pos_warehouse = await _get_pos_warehouse(db, branch_id, current_user.company_id)
    query = select(Product, Category).outerjoin(Category, Category.id == Product.category_id).where(
        Product.company_id == current_user.company_id, Product.is_active == True
    ).options(selectinload(Product.variants))
    result = await db.execute(query)
    rows = result.all()
    product_ids = [product.id for product, _category in rows]
    if price_list_id:
        price_list_exists = await db.scalar(
            select(PriceList.id).where(
                PriceList.id == price_list_id,
                PriceList.company_id == current_user.company_id,
                PriceList.type == "SALE",
                PriceList.is_active.is_(True),
                PriceList.active.is_(True),
            )
        )
        if not price_list_exists:
            raise HTTPException(status_code=404, detail="Lista de precios de venta no encontrada")
    pricing_context = await load_price_list_context(
        db, price_list_id, product_ids, current_user.company_id
    )
    inventory_result = await db.execute(
        select(Inventory.product_id, Inventory.variant_id, Inventory.quantity, Inventory.reserved_quantity).where(
            Inventory.branch_id == branch_id,
            Inventory.warehouse_id == pos_warehouse.id if pos_warehouse else Inventory.warehouse_id.is_(None),
            Inventory.product_id.in_(product_ids) if product_ids else False,
        )
    )
    stock_map: dict[tuple[uuid.UUID, uuid.UUID | None], float] = {}
    for product_id, variant_id, quantity, reserved_quantity in inventory_result.all():
        key = (product_id, variant_id)
        stock_map[key] = stock_map.get(key, 0.0) + max(0.0, float(quantity or 0) - float(reserved_quantity or 0))

    products = []
    for product, category in rows:
        variant_payload = []
        for variant in product.variants or []:
            variant_price = resolve_price(pricing_context, product, variant)
            variant_payload.append({
                "id": variant.id,
                "name": variant.name,
                "sku": variant.sku,
                "attributes": variant.attributes or {},
                "price": variant_price,
                "stock": stock_map.get((product.id, variant.id), 0.0),
            })
        product_stock = sum(item["stock"] for item in variant_payload) if variant_payload else stock_map.get((product.id, None), 0.0)
        products.append({
            "id": product.id,
            "name": product.name,
            "sku": product.sku,
            "barcode": product.barcode,
            "price": resolve_price(pricing_context, product),
            "stock": product_stock,
            "category_id": product.category_id,
            "category_name": category.name if category else None,
            "image_url": product.image_url,
            "variants": variant_payload,
        })
        
    return products


@router.get("/sessions/current", response_model=schemas.POSSessionOut | None)
async def get_current_pos_session(
    branch_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    result = await db.execute(
        select(POSSession).where(
            POSSession.company_id == current_user.company_id,
            POSSession.user_id == current_user.id,
            POSSession.branch_id == branch_id,
            POSSession.status == POSSessionStatus.OPEN
        )
    )
    session = result.scalars().first()
    if not session:
        return None

    cash_sales_total = await _compute_cash_sales_total(db, session.id)
    expected_amount = session.opening_amount + cash_sales_total

    return _session_out(session, cash_sales_total, expected_amount=expected_amount)


@router.get("/sessions", response_model=List[schemas.POSSessionListItem])
async def list_pos_sessions(
    branch_id: uuid.UUID | None = None,
    status: schemas.POSSessionStatus | None = None,
    user_id: uuid.UUID | None = None,
    opened_from: date | None = None,
    opened_to: date | None = None,
    limit: int = 50,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    settings = await _load_pos_settings(db, current_user)
    if not bool(settings.get("show_sessions_manager", True)):
        raise HTTPException(status_code=403, detail="El gestor de cajas esta deshabilitado en la configuracion del POS.")

    scope = str(settings.get("session_visibility_scope") or "branch").lower()
    if scope not in {"own", "branch", "company"}:
        scope = "branch"

    safe_limit = max(1, min(limit, 200))
    query = (
        select(POSSession, Branch.name, User.full_name, User.email)
        .join(Branch, Branch.id == POSSession.branch_id)
        .join(User, User.id == POSSession.user_id)
        .where(POSSession.company_id == current_user.company_id)
    )
    current_branch_id = getattr(current_user, "branch_id", None)
    if scope == "own":
        query = query.where(POSSession.user_id == current_user.id)
    elif scope == "branch":
        if current_branch_id:
            query = query.where(POSSession.branch_id == current_branch_id)
        elif branch_id:
            query = query.where(POSSession.branch_id == branch_id)
        else:
            query = query.where(POSSession.user_id == current_user.id)

    if branch_id:
        query = query.where(POSSession.branch_id == branch_id)
    if status:
        query = query.where(POSSession.status == POSSessionStatus(status.value))
    if user_id:
        query = query.where(POSSession.user_id == user_id)
    if opened_from:
        start_dt = datetime.combine(opened_from, time.min, tzinfo=timezone.utc)
        query = query.where(POSSession.opened_at >= start_dt)
    if opened_to:
        end_dt = datetime.combine(opened_to, time.max, tzinfo=timezone.utc)
        query = query.where(POSSession.opened_at <= end_dt)

    query = query.order_by(POSSession.opened_at.desc()).limit(safe_limit)
    rows = (await db.execute(query)).all()
    response: list[schemas.POSSessionListItem] = []
    for session, branch_name, user_full_name, user_email in rows:
        total_sales, cash_total, _card_total, _credit_total, tx_count = await _compute_session_sales_breakdown(db, session.id)
        expected_amount = session.opening_amount + cash_total if session.status == POSSessionStatus.OPEN else session.expected_amount
        response.append(
            schemas.POSSessionListItem(
                id=session.id,
                branch_id=session.branch_id,
                branch_name=branch_name,
                user_id=session.user_id,
                user_name=user_full_name or user_email,
                status=schemas.POSSessionStatus(session.status.value),
                opened_at=session.opened_at,
                closed_at=session.closed_at,
                opening_amount=session.opening_amount,
                expected_amount=expected_amount,
                counted_amount=session.counted_amount,
                over_short=session.over_short,
                cash_sales_total=cash_total,
                total_sales=total_sales,
                transactions_count=tx_count
            )
        )
    return response


@router.get("/sessions/{session_id}/stats", response_model=schemas.POSSessionStatsOut)
async def get_pos_session_stats(
    session_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    settings = await _load_pos_settings(db, current_user)
    if not bool(settings.get("show_sessions_manager", True)):
        raise HTTPException(status_code=403, detail="El gestor de cajas esta deshabilitado en la configuracion del POS.")

    result = await db.execute(
        select(POSSession, Branch.name, User.full_name, User.email)
        .join(Branch, Branch.id == POSSession.branch_id)
        .join(User, User.id == POSSession.user_id)
        .where(
            POSSession.id == session_id,
            POSSession.company_id == current_user.company_id
        )
    )
    row = result.first()
    if not row:
        raise HTTPException(status_code=404, detail="Sesion POS no encontrada.")

    session, branch_name, user_full_name, user_email = row
    current_branch_id = getattr(current_user, "branch_id", None)
    scope = str(settings.get("session_visibility_scope") or "branch").lower()
    if scope == "own" and session.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="No puedes ver estadisticas de caja de otro usuario.")
    if scope == "branch" and current_branch_id and session.branch_id != current_branch_id:
        raise HTTPException(status_code=403, detail="No puedes ver estadisticas de cajas de otra sucursal.")

    total_sales, cash_total, card_total, credit_total, tx_count = await _compute_session_sales_breakdown(db, session.id)
    expected_amount = session.opening_amount + cash_total if session.status == POSSessionStatus.OPEN else session.expected_amount
    average_ticket = (total_sales / tx_count) if tx_count > 0 else 0.0

    return schemas.POSSessionStatsOut(
        id=session.id,
        branch_id=session.branch_id,
        branch_name=branch_name,
        user_id=session.user_id,
        user_name=user_full_name or user_email,
        status=schemas.POSSessionStatus(session.status.value),
        opened_at=session.opened_at,
        closed_at=session.closed_at,
        opening_amount=session.opening_amount,
        expected_amount=expected_amount,
        counted_amount=session.counted_amount,
        over_short=session.over_short,
        transactions_count=tx_count,
        total_sales=total_sales,
        cash_sales_total=cash_total,
        card_sales_total=card_total,
        credit_sales_total=credit_total,
        average_ticket=average_ticket,
        closing_audit=_extract_marker_payload(session.closing_note, AUDIT_MARKER),
        reopen_audit=_extract_marker_payload(session.closing_note, REOPEN_MARKER),
        can_reopen=bool(settings.get("allow_reopen_closed_sessions", True)) and _has_permission(current_user, "manage_sales"),
    )


@router.post("/sessions/open", response_model=schemas.POSSessionOut)
async def open_pos_session(
    payload: schemas.POSSessionOpenIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    settings = await _load_pos_settings(db, current_user)
    await get_company_owned(
        db,
        Branch,
        payload.branch_id,
        current_user.company_id,
        "Sucursal no encontrada",
    )

    existing_result = await db.execute(
        select(POSSession).where(
            POSSession.company_id == current_user.company_id,
            POSSession.user_id == current_user.id,
            POSSession.branch_id == payload.branch_id,
            POSSession.status == POSSessionStatus.OPEN
        )
    )
    existing_session = existing_result.scalars().first()
    if existing_session:
        cash_sales_total = await _compute_cash_sales_total(db, existing_session.id)
        expected_amount = existing_session.opening_amount + cash_sales_total
        return _session_out(existing_session, cash_sales_total, expected_amount=expected_amount)

    allow_multi = bool(settings.get("allow_multiple_open_sessions_per_branch", True))
    if not allow_multi:
        branch_open_result = await db.execute(
            select(POSSession).where(
                POSSession.company_id == current_user.company_id,
                POSSession.branch_id == payload.branch_id,
                POSSession.status == POSSessionStatus.OPEN
            )
        )
        branch_open_session = branch_open_result.scalars().first()
        if branch_open_session:
            raise HTTPException(
                status_code=400,
                detail="Ya existe una caja abierta en esta sucursal. Cierra la caja actual o habilita multiples cajas en configuracion POS."
            )

    session = POSSession(
        company_id=current_user.company_id,
        branch_id=payload.branch_id,
        user_id=current_user.id,
        status=POSSessionStatus.OPEN,
        opened_at=datetime.now(timezone.utc),
        opening_amount=max(payload.opening_amount, 0.0),
        counted_amount=0.0,
        expected_amount=max(payload.opening_amount, 0.0),
        over_short=0.0,
        closing_note=payload.opening_note
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)

    return _session_out(session, cash_sales_total=0.0, expected_amount=session.opening_amount)


@router.post("/sessions/{session_id}/close", response_model=schemas.POSSessionOut)
async def close_pos_session(
    session_id: uuid.UUID,
    payload: schemas.POSSessionCloseIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    result = await db.execute(
        select(POSSession).where(
            POSSession.id == session_id,
            POSSession.company_id == current_user.company_id,
            POSSession.user_id == current_user.id
        ).with_for_update()
    )
    session = result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Sesion POS no encontrada.")

    if session.status != POSSessionStatus.OPEN:
        raise HTTPException(status_code=400, detail="La caja ya esta cerrada.")

    cash_sales_total = await _compute_cash_sales_total(db, session.id)
    total_sales, cash_total, card_total, credit_total, tx_count = await _compute_session_sales_breakdown(db, session.id)
    expected_amount = session.opening_amount + cash_sales_total
    counted_amount = payload.counted_amount
    over_short = counted_amount - expected_amount
    audit_payload = {
        "closed_at": datetime.now(timezone.utc).isoformat(),
        "closed_by_user_id": str(current_user.id),
        "transactions_count": tx_count,
        "opening_amount": session.opening_amount,
        "total_sales": total_sales,
        "cash_sales_total": cash_total,
        "card_sales_total": card_total,
        "credit_sales_total": credit_total,
        "expected_amount": expected_amount,
        "counted_amount": counted_amount,
        "over_short": over_short,
    }

    session.status = POSSessionStatus.CLOSED
    session.closed_at = datetime.now(timezone.utc)
    session.expected_amount = expected_amount
    session.counted_amount = counted_amount
    session.over_short = over_short
    session.closing_note = _append_note_marker(payload.closing_note, AUDIT_MARKER, audit_payload)

    await db.commit()
    await db.refresh(session)

    return _session_out(session, cash_sales_total=cash_sales_total, expected_amount=expected_amount)


@router.post("/sessions/{session_id}/reopen", response_model=schemas.POSSessionOut)
async def reopen_pos_session(
    session_id: uuid.UUID,
    payload: schemas.POSSessionReopenIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    settings = await _load_pos_settings(db, current_user)
    if not bool(settings.get("allow_reopen_closed_sessions", True)):
        raise HTTPException(status_code=403, detail="La reapertura de cajas esta deshabilitada en configuracion POS.")
    if not _has_permission(current_user, "manage_sales"):
        raise HTTPException(status_code=403, detail="Solo supervisor/gerencia puede reabrir cajas.")

    reason = (payload.reason or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="Debes indicar un motivo de reapertura.")

    result = await db.execute(
        select(POSSession).where(
            POSSession.id == session_id,
            POSSession.company_id == current_user.company_id
        )
    )
    session = result.scalars().first()
    if not session:
        raise HTTPException(status_code=404, detail="Sesion POS no encontrada.")
    if session.status != POSSessionStatus.CLOSED:
        raise HTTPException(status_code=400, detail="Solo se pueden reabrir cajas cerradas.")

    reopen_audit = {
        "reopened_at": datetime.now(timezone.utc).isoformat(),
        "reopened_by_user_id": str(current_user.id),
        "reason": reason,
        "previous_closed_at": session.closed_at.isoformat() if session.closed_at else None,
        "previous_counted_amount": float(session.counted_amount or 0.0),
        "previous_expected_amount": float(session.expected_amount or 0.0),
        "previous_over_short": float(session.over_short or 0.0),
    }

    cash_sales_total = await _compute_cash_sales_total(db, session.id)
    session.status = POSSessionStatus.OPEN
    session.closed_at = None
    session.expected_amount = session.opening_amount + cash_sales_total
    session.counted_amount = 0.0
    session.over_short = 0.0
    session.closing_note = _append_note_marker(session.closing_note, REOPEN_MARKER, reopen_audit)

    await db.commit()
    await db.refresh(session)
    return _session_out(session, cash_sales_total=cash_sales_total, expected_amount=session.expected_amount)


@router.post("/sales/{sale_id}/void", response_model=schemas.POSVoidOut)
async def void_pos_sale(
    sale_id: uuid.UUID,
    payload: schemas.POSVoidIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(check_pos_app)
) -> Any:
    settings = await _load_pos_settings(db, current_user)
    if bool(settings.get("require_manager_for_void", True)) and not _has_permission(current_user, "manage_sales"):
        raise HTTPException(status_code=403, detail="Para anular ventas se requiere permiso de gestion de ventas.")

    result = await db.execute(
        select(Sale).options(
            selectinload(Sale.items).selectinload(SaleItem.product),
            selectinload(Sale.items).selectinload(SaleItem.variant),
            selectinload(Sale.client)
        ).where(
            Sale.id == sale_id,
            Sale.company_id == current_user.company_id
        ).with_for_update()
    )
    sale = result.scalars().first()
    if not sale:
        raise HTTPException(status_code=404, detail="Venta no encontrada.")

    if sale.status == SaleStatus.CANCELLED:
        raise HTTPException(status_code=400, detail="La venta ya esta anulada.")

    if sale.status != SaleStatus.COMPLETED:
        raise HTTPException(status_code=400, detail="Solo se pueden anular ventas POS completadas.")

    if sale.payment_method == "CREDIT":
        raise HTTPException(status_code=400, detail="Las ventas a credito deben devolverse desde modulo de devoluciones.")
    if sale.payment_method != "CASH":
        raise HTTPException(
            status_code=409,
            detail="Solo se pueden anular cobros en efectivo desde la caja abierta. Para otros medios, registra una devolución con su reembolso.",
        )

    if sale.pos_session_id:
        pos_session = await db.scalar(
            select(POSSession)
            .where(
                POSSession.id == sale.pos_session_id,
                POSSession.company_id == current_user.company_id,
            )
            .with_for_update()
        )
        if not pos_session or pos_session.status != POSSessionStatus.OPEN:
            raise HTTPException(
                status_code=409,
                detail="La caja de esta venta ya está cerrada. Registra una devolución para corregir el cobro y el inventario.",
            )

    for item in sale.items:
        inventory = await lock_sale_inventory(
            db,
            company_id=current_user.company_id,
            branch_id=sale.branch_id,
            warehouse_id=sale.warehouse_id,
            product_id=item.product_id,
            variant_id=item.variant_id,
        )
        if not inventory:
            inventory = Inventory(
                product_id=item.product_id,
                variant_id=item.variant_id,
                branch_id=sale.branch_id,
                warehouse_id=sale.warehouse_id,
                quantity=0.0,
                reserved_quantity=0.0,
                company_id=current_user.company_id
            )
            db.add(inventory)

        previous_stock = inventory.quantity
        inventory.quantity = previous_stock + item.quantity

        movement = InventoryMovement(
            product_id=item.product_id,
            variant_id=item.variant_id,
            branch_id=sale.branch_id,
            warehouse_id=sale.warehouse_id,
            user_id=current_user.id,
            type=MovementType.IN,
            quantity=item.quantity,
            previous_stock=previous_stock,
            new_stock=inventory.quantity,
            reference_id=str(sale.id),
            reason=f"Anulacion POS: {payload.reason or 'Sin motivo'}",
            company_id=current_user.company_id
        )
        db.add(movement)

    sale.status = SaleStatus.CANCELLED
    note = payload.reason or "Sin motivo"
    sale.notes = f"{sale.notes or ''}\n[POS VOID] {note}".strip()

    await db.commit()
    await db.refresh(sale)

    return schemas.POSVoidOut(
        success=True,
        sale_id=sale.id,
        status=sale.status.value,
        detail="Venta anulada y stock restaurado."
    )


@router.post("/checkout", response_model=dict)
async def pos_checkout(
    *,
    db: AsyncSession = Depends(get_db),
    checkout_in: schemas.POSCheckout,
    current_user: User = Depends(check_pos_app)
) -> Any:
    """
    Fast checkout logic for POS:
    1. Creates Sale in COMPLETED status.
    2. Deducts Inventory instantly.
    3. Registers Payment.
    """
    try:
        company_id = current_user.company_id
        payload_hash = _pos_checkout_payload_hash(checkout_in)
        replay = await _existing_pos_checkout_response(
            db, current_user.company_id, checkout_in.idempotency_key, payload_hash,
        )
        if replay:
            return replay
        if not checkout_in.items:
            raise HTTPException(status_code=400, detail="Agrega al menos un producto para cobrar")

        payment_method = checkout_in.payment_method.upper().strip()
        if payment_method not in {"CASH", "CARD", "CREDIT", "MIXED"}:
            raise HTTPException(status_code=400, detail="Método de pago no válido para POS")
        if payment_method == "CREDIT" and not checkout_in.client_id:
            raise HTTPException(status_code=400, detail="Selecciona un cliente para una venta a crédito")

        request_record = POSCheckoutRequest(
            company_id=current_user.company_id,
            idempotency_key=checkout_in.idempotency_key,
            payload_hash=payload_hash,
        )
        db.add(request_record)
        try:
            await db.flush()
        except IntegrityError:
            await db.rollback()
            replay = await _existing_pos_checkout_response(
                db, company_id, checkout_in.idempotency_key, payload_hash,
            )
            if replay:
                return replay
            raise

        branch_result = await db.execute(
            select(Branch.id).where(
                Branch.id == checkout_in.branch_id,
                Branch.company_id == current_user.company_id,
            )
        )
        if not branch_result.scalar_one_or_none():
            raise HTTPException(status_code=404, detail="Sucursal no encontrada")

        # POS consumes the branch's configured default warehouse. Inventory is
        # keyed by warehouse as well as product/branch/variant, so selecting an
        # arbitrary row can otherwise sell from a different stock pool than
        # the one staff sees as the branch default.
        pos_warehouse = await _get_pos_warehouse(db, checkout_in.branch_id, current_user.company_id)

        client_price_list_id = None
        if checkout_in.client_id:
            client_result = await db.execute(
                select(Client.id, Client.price_list_id).where(
                    Client.id == checkout_in.client_id,
                    Client.company_id == current_user.company_id,
                )
            )
            client_row = client_result.first()
            if not client_row:
                raise HTTPException(status_code=404, detail="Cliente no encontrado")
            client_price_list_id = client_row.price_list_id

        effective_price_list_id = checkout_in.price_list_id or client_price_list_id
        if checkout_in.price_list_id or client_price_list_id:
            price_list_exists = await db.scalar(
                select(PriceList.id).where(
                    PriceList.id == effective_price_list_id,
                    PriceList.company_id == current_user.company_id,
                    PriceList.type == "SALE",
                    PriceList.is_active.is_(True),
                    PriceList.active.is_(True),
                )
            )
            if not price_list_exists:
                if checkout_in.price_list_id:
                    raise HTTPException(status_code=400, detail="La lista de precios de venta no está activa o no pertenece a la empresa")
                effective_price_list_id = None

        quantities_by_product = {}
        for item in checkout_in.items:
            if item.quantity <= 0 or item.price < 0 or item.discount < 0:
                raise HTTPException(status_code=400, detail="Las cantidades, precios y descuentos deben ser válidos")
            key = (item.product_id, item.variant_id)
            quantities_by_product[key] = quantities_by_product.get(key, 0) + item.quantity

        product_result = await db.execute(
            select(Product).where(
                Product.id.in_({product_id for product_id, _variant_id in quantities_by_product}),
                Product.company_id == current_user.company_id,
            ).options(selectinload(Product.variants))
        )
        products = {product.id: product for product in product_result.scalars().all()}
        if len(products) != len({product_id for product_id, _variant_id in quantities_by_product}):
            raise HTTPException(status_code=404, detail="Uno o más productos no pertenecen a la empresa")
        pricing_context = await load_price_list_context(
            db,
            effective_price_list_id,
            list(products),
            current_user.company_id,
        )
        variant_prices: dict[tuple[uuid.UUID, uuid.UUID | None], float] = {}
        locked_inventory: dict[tuple[uuid.UUID, uuid.UUID | None], Inventory | None] = {}
        for (product_id, variant_id), quantity in quantities_by_product.items():
            product = products[product_id]
            if not product.sale_ok:
                raise HTTPException(status_code=400, detail=f"El producto '{product.name}' no está habilitado para venta")
            variant = None
            if product.variants:
                if not variant_id:
                    raise HTTPException(status_code=400, detail=f"Selecciona una variante para '{product.name}'")
                variant = next((entry for entry in product.variants if entry.id == variant_id), None)
                if not variant:
                    raise HTTPException(status_code=400, detail=f"La variante no pertenece a '{product.name}'")
            elif variant_id:
                raise HTTPException(status_code=400, detail=f"El producto '{product.name}' no tiene esa variante")
            variant_prices[(product_id, variant_id)] = resolve_price(pricing_context, product, variant)
            if next(
                item.discount for item in checkout_in.items
                if item.product_id == product_id and item.variant_id == variant_id
            ) > variant_prices[(product_id, variant_id)] * quantity:
                raise HTTPException(status_code=400, detail="El descuento no puede superar el valor del artículo")
            if not product.track_inventory:
                continue
            inventory = await lock_sale_inventory(
                db,
                company_id=current_user.company_id,
                branch_id=checkout_in.branch_id,
                warehouse_id=pos_warehouse.id if pos_warehouse else None,
                product_id=product_id,
                variant_id=variant_id,
            )
            locked_inventory[(product_id, variant_id)] = inventory
            available = (inventory.quantity - inventory.reserved_quantity) if inventory else 0
            if available < quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"Stock insuficiente para '{product.name}'. Disponible: {available:g}",
                )

        session_result = await db.execute(
            select(POSSession).where(
                POSSession.company_id == current_user.company_id,
                POSSession.user_id == current_user.id,
                POSSession.branch_id == checkout_in.branch_id,
                POSSession.status == POSSessionStatus.OPEN
            ).with_for_update()
        )
        open_session = session_result.scalars().first()
        if not open_session:
            raise HTTPException(status_code=400, detail="Debes abrir caja antes de cobrar en POS.")

        # 1. Create Sale Header
        sale = Sale(
            branch_id=checkout_in.branch_id,
            user_id=current_user.id,
            pos_session_id=open_session.id,
            client_id=checkout_in.client_id,
            status=SaleStatus.COMPLETED, # Instantly completed
            payment_method=payment_method,
            notes=checkout_in.notes or "Venta POS",
            subtotal=0.0,
            tax=0.0,
            discount=0.0,
            total=0.0,
            company_id=current_user.company_id,
            warehouse_id=pos_warehouse.id if pos_warehouse else None,
            completed_at=datetime.now(timezone.utc),
            delivered_at=datetime.now(timezone.utc)
        )
        db.add(sale)
        await db.flush()
        
        total_amount = 0.0
        
        # 2. Process Items and Inventory
        for item_in in checkout_in.items:
            # Sale Item
            effective_price = variant_prices[(item_in.product_id, item_in.variant_id)]
            item_total = (effective_price * item_in.quantity) - item_in.discount
            total_amount += item_total
            
            sale_item = SaleItem(
                sale_id=sale.id,
                product_id=item_in.product_id,
                variant_id=item_in.variant_id,
                quantity=item_in.quantity,
                quantity_picked=item_in.quantity, # Fully picked
                price=effective_price,
                discount=item_in.discount,
                total=item_total
            )
            db.add(sale_item)
            
            product = products[item_in.product_id]
            if not product.track_inventory:
                continue

            # Inventory Deduction
            inventory = locked_inventory[(item_in.product_id, item_in.variant_id)]
            if inventory is None:
                raise HTTPException(status_code=400, detail=f"Stock insuficiente para '{product.name}'. Disponible: 0")
            # Capture stock BEFORE deduction for the kardex
            prev_qty = inventory.quantity
            inventory.quantity -= item_in.quantity
            new_qty = inventory.quantity
            
            # Inventory Movement (kardex entry)
            movement = InventoryMovement(
                product_id=item_in.product_id,
                variant_id=item_in.variant_id,
                branch_id=checkout_in.branch_id,
                warehouse_id=pos_warehouse.id if pos_warehouse else None,
                user_id=current_user.id,
                type=MovementType.OUT,
                quantity=-item_in.quantity,
                previous_stock=prev_qty,
                new_stock=new_qty,
                unit_cost=inventory.average_cost,
                reference_id=str(sale.id),
                reason=f"Venta POS \u2014 {current_user.full_name or current_user.email}",
                company_id=current_user.company_id,
            )
            db.add(movement)
            
        # 3. Finalize Sale
        sale.subtotal = total_amount
        sale.total = total_amount

        payment_records, change_amount = _resolve_pos_payment_records(
            payment_method,
            total_amount,
            checkout_in.amount_paid,
            checkout_in.payment_splits,
            checkout_in.cash_received,
        )

        # 4. Store each settled tender separately so session cash/card
        # reconciliation and daily reports continue to group by payment method.
        for method, amount in payment_records:
            db.add(Payment(sale_id=sale.id, method=method, amount=amount))

        # 5. CRM: If CREDIT, register debt
        if sale.payment_method == "CREDIT" and sale.client_id:
            from app.models.client import Client
            from app.models.account_ledger import AccountLedger, LedgerType, PartnerType
            
            client_result = await db.execute(select(Client).where(Client.id == sale.client_id))
            client = client_result.scalar_one_or_none()
            if client:
                new_balance = client.current_balance + sale.total
                client.current_balance = new_balance
                db.add(client)
                
                ledger = AccountLedger(
                    partner_id=client.id,
                    partner_type=PartnerType.CLIENT,
                    type=LedgerType.CHARGE,
                    amount=sale.total,
                    balance_after=new_balance,
                    reference_id=str(sale.id),
                    description=f"Venta POS a crédito",
                    company_id=current_user.company_id,
                    created_by_id=current_user.id,
                )
                db.add(ledger)

        response_payload = {
            "success": True,
            "sale_id": str(sale.id),
            "total": sale.total,
            "change": change_amount,
        }
        request_record.sale_id = sale.id
        request_record.response_payload = response_payload
        await db.commit()
        await db.refresh(sale)
        return response_payload

    except HTTPException:
        await db.rollback()
        raise
    except Exception as e:
        await db.rollback()
        raise HTTPException(status_code=400, detail=str(e))
