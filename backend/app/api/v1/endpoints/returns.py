from typing import Annotated, Any, List
from html import escape
import unicodedata
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import String, cast, func, or_, select
from sqlalchemy.orm import selectinload
from app.core.database import get_db
from app.models.return_order import ReturnOrder, ReturnOrderItem, ReturnStatus, ReturnType
from app.models.sale import Sale, SaleItem, SaleStatus
from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.user import User
from app.models.product import Product
from app.models.client import Client
from app.models.storefront import StorefrontOrder
from app.models.account_ledger import AccountLedger, LedgerType, PartnerType
from app.core.permissions import PermissionChecker
from app.core.audit import log_activity, log_sale_event
from app.schemas import return_order as schemas
from app.services.email import EmailService
from app.services.payment_requests import check_payment_request, remember_payment
from datetime import datetime, timezone
import uuid

router = APIRouter()


def _return_line_amount(line_total: float, line_quantity: float, quantity_returned: float) -> tuple[float, float]:
    unit_amount = float(line_total or 0.0) / float(line_quantity or 1.0)
    return unit_amount, unit_amount * float(quantity_returned)


def _return_options():
    """Common eager-loading options for return queries."""
    from sqlalchemy.orm import selectinload
    return [
        selectinload(ReturnOrder.items).selectinload(ReturnOrderItem.product).options(
            selectinload(Product.brand),
            selectinload(Product.unit_of_measure),
            selectinload(Product.purchase_uom),
            selectinload(Product.variants),
            selectinload(Product.images),
        ),
        selectinload(ReturnOrder.items).selectinload(ReturnOrderItem.sale_item),
        selectinload(ReturnOrder.creator),
        selectinload(ReturnOrder.approver),
    ]


@router.get("", response_model=List[schemas.ReturnOrderResponse])
async def list_returns(
    db: AsyncSession = Depends(get_db),
    sale_id: uuid.UUID | None = None,
    status: ReturnStatus | None = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """List return orders for the company."""
    query = select(ReturnOrder).options(*_return_options()).where(
        ReturnOrder.company_id == current_user.company_id
    )
    if sale_id:
        query = query.where(ReturnOrder.sale_id == sale_id)
    if status:
        query = query.where(ReturnOrder.status == status)
    if search and search.strip():
        term = "".join(c for c in unicodedata.normalize("NFD", search.strip()) if not unicodedata.combining(c))
        term = term.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        pattern = f"%{term}%"
        matches = lambda column: func.lumefy_unaccent(column).ilike(pattern, escape="\\")
        query = query.where(or_(matches(cast(ReturnOrder.id, String)), matches(cast(ReturnOrder.sale_id, String)),
            matches(ReturnOrder.reason), matches(ReturnOrder.refund_reference), ReturnOrder.creator.has(matches(User.full_name))))
    query = query.order_by(ReturnOrder.created_at.desc(), ReturnOrder.id.desc()).offset(skip)
    if limit is not None:
        query = query.limit(limit)
    result = await db.execute(query)
    return result.scalars().all()


@router.get("/{return_id}", response_model=schemas.ReturnOrderResponse)
async def get_return(
    return_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("view_sales")),
) -> Any:
    """Get a single return order."""
    result = await db.execute(
        select(ReturnOrder).options(*_return_options()).where(
            ReturnOrder.id == return_id,
            ReturnOrder.company_id == current_user.company_id,
        )
    )
    ret = result.scalars().first()
    if not ret:
        raise HTTPException(status_code=404, detail="Return order not found")
    return ret


@router.post("", response_model=schemas.ReturnOrderResponse)
async def create_return(
    *,
    db: AsyncSession = Depends(get_db),
    return_in: schemas.ReturnOrderCreate,
    current_user: User = Depends(PermissionChecker("manage_sales")),
    idempotency_key: Annotated[uuid.UUID | None, Header()] = None,
) -> Any:
    """Create a return order from a sale."""
    operation = "sale_return"
    digest, previous = await check_payment_request(
        db, current_user.company_id, operation, idempotency_key, return_in.model_dump(mode="json")
    )
    if previous:
        result = await db.execute(select(ReturnOrder).options(*_return_options()).where(
            ReturnOrder.id == previous, ReturnOrder.company_id == current_user.company_id
        ))
        existing = result.scalars().first()
        if not existing:
            raise HTTPException(status_code=409, detail="No se encontró la devolución original")
        return existing
    try:
        # Validate sale exists and is in valid state
        sale_result = await db.execute(
        select(Sale).options(selectinload(Sale.items)).where(
                Sale.id == return_in.sale_id,
                Sale.company_id == current_user.company_id,
            ).with_for_update()
        )
        sale = sale_result.scalars().first()
        if not sale:
            raise HTTPException(status_code=404, detail="Sale not found")
        
        if sale.status not in (SaleStatus.DELIVERED, SaleStatus.COMPLETED):
            raise HTTPException(
                status_code=400,
                detail=f"Returns can only be created for DELIVERED or COMPLETED sales. Current: {sale.status.value}"
            )

        # Build item lookup
        sale_items_map = {str(si.id): si for si in sale.items}
        requested_by_sale_item: dict[str, float] = {}
        for item_in in return_in.items:
            key = str(item_in.sale_item_id)
            requested_by_sale_item[key] = requested_by_sale_item.get(key, 0.0) + item_in.quantity
        
        total_refund = 0.0
        return_items = []
        all_items_full = len(requested_by_sale_item) == len(sale.items)
        
        for sale_item_id, requested_quantity in requested_by_sale_item.items():
            sale_item = sale_items_map.get(sale_item_id)
            if not sale_item:
                raise HTTPException(status_code=400, detail=f"Sale item {sale_item_id} not found in sale")
            
            if requested_quantity <= 0:
                raise HTTPException(status_code=400, detail="Return quantity must be greater than 0")
            returned_result = await db.execute(
                select(func.coalesce(func.sum(ReturnOrderItem.quantity_returned), 0.0))
                .join(ReturnOrder, ReturnOrder.id == ReturnOrderItem.return_order_id)
                .where(
                    ReturnOrderItem.sale_item_id == sale_item.id,
                    ReturnOrder.company_id == current_user.company_id,
                    ReturnOrder.status.in_([ReturnStatus.PENDING, ReturnStatus.APPROVED]),
                )
            )
            previously_returned = float(returned_result.scalar_one())
            if previously_returned + requested_quantity > sale_item.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=f"La cantidad a devolver excede la cantidad disponible para {sale_item.product_id}"
                )
            
            if requested_quantity < sale_item.quantity:
                all_items_full = False
            
            effective_unit_price, subtotal = _return_line_amount(
                sale_item.total, sale_item.quantity, requested_quantity,
            )
            total_refund += subtotal
            
            return_items.append(ReturnOrderItem(
                sale_item_id=sale_item.id,
                product_id=sale_item.product_id,
                quantity_returned=requested_quantity,
                unit_price=effective_unit_price,
                subtotal=subtotal,
                company_id=current_user.company_id,
            ))
        
        # Determine if partial or total
        is_total = all_items_full
        
        return_order = ReturnOrder(
            sale_id=return_in.sale_id,
            created_by=current_user.id,
            return_type=ReturnType.TOTAL if is_total else ReturnType.PARTIAL,
            status=ReturnStatus.PENDING,
            reason=return_in.reason,
            notes=return_in.notes,
            total_refund=total_refund,
            company_id=current_user.company_id,
        )
        return_order.items = return_items
        
        db.add(return_order)
        await db.flush()
        remember_payment(db, current_user.company_id, operation, idempotency_key, digest, return_order.id)
        await db.commit()
        await db.refresh(return_order)
        
        # Re-fetch with eager loading
        result = await db.execute(
            select(ReturnOrder).options(*_return_options()).where(ReturnOrder.id == return_order.id)
        )
        return result.scalars().first()
    except HTTPException:
        raise
    except Exception as e:
        import traceback
        traceback.print_exc()
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/{return_id}/approve", response_model=schemas.ReturnOrderResponse)
async def approve_return(
    return_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> Any:
    """Approve a return, restore inventory and apply financial reversal when needed."""
    result = await db.execute(
        select(ReturnOrder).options(
        selectinload(ReturnOrder.items)
            .selectinload(ReturnOrderItem.sale_item),
        ).where(
            ReturnOrder.id == return_id,
            ReturnOrder.company_id == current_user.company_id,
        ).with_for_update()
    )
    ret = result.scalars().first()
    if not ret:
        raise HTTPException(status_code=404, detail="Return order not found")
    if ret.status != ReturnStatus.PENDING:
        raise HTTPException(status_code=400, detail=f"Return must be PENDING. Current: {ret.status.value}")
    
    # Get the sale to know which branch to restock
    sale_result = await db.execute(select(Sale).where(
        Sale.id == ret.sale_id,
        Sale.company_id == current_user.company_id,
    ).with_for_update())
    sale = sale_result.scalars().first()
    if not sale:
        raise HTTPException(status_code=404, detail="Related sale not found")
    
    product_result = await db.execute(
        select(Product).where(
            Product.id.in_({item.product_id for item in ret.items}),
            Product.company_id == current_user.company_id,
        )
    )
    products = {product.id: product for product in product_result.scalars().all()}

    # Restore inventory only for products that are actually tracked.
    for item in ret.items:
        product = products.get(item.product_id)
        if not product:
            raise HTTPException(status_code=400, detail="Un producto de la devolución no pertenece a la empresa")
        if not product.track_inventory:
            continue
        # Get current inventory
        inv_result = await db.execute(
            select(Inventory).where(
                Inventory.company_id == current_user.company_id,
                Inventory.product_id == item.product_id,
                Inventory.branch_id == sale.branch_id,
                Inventory.warehouse_id == sale.warehouse_id if sale.warehouse_id else Inventory.warehouse_id.is_(None),
                Inventory.variant_id == (item.sale_item.variant_id if item.sale_item else None) if (item.sale_item and item.sale_item.variant_id) else Inventory.variant_id.is_(None),
            ).with_for_update()
        )
        inventory = inv_result.scalars().first()
        
        previous_stock = 0.0
        if inventory:
            previous_stock = inventory.quantity
        else:
            inventory = Inventory(
                product_id=item.product_id,
                variant_id=item.sale_item.variant_id if item.sale_item else None,
                branch_id=sale.branch_id,
                warehouse_id=sale.warehouse_id,
                quantity=0.0,
                company_id=current_user.company_id,
            )
            db.add(inventory)
        
        new_stock = previous_stock + item.quantity_returned
        inventory.quantity = new_stock
        
        # Record movement
        movement = InventoryMovement(
            product_id=item.product_id,
            variant_id=item.sale_item.variant_id if item.sale_item else None,
            branch_id=sale.branch_id,
            warehouse_id=sale.warehouse_id,
            user_id=current_user.id,
            type=MovementType.IN,
            quantity=item.quantity_returned,
            previous_stock=previous_stock,
            new_stock=new_stock,
            reason=f"Return approved: {ret.reason or 'N/A'}",
            reference_id=str(ret.id),
            company_id=current_user.company_id,
        )
        db.add(movement)

    # Financial reversal for credit sales: reduce customer's AR balance
    if sale.payment_method == "CREDIT" and sale.client_id:
        client_result = await db.execute(
            select(Client).where(
                Client.id == sale.client_id,
                Client.company_id == current_user.company_id
            ).with_for_update()
        )
        client = client_result.scalars().first()
        if client:
            new_balance = client.current_balance - float(ret.total_refund or 0.0)
            client.current_balance = new_balance
            db.add(
                AccountLedger(
                    partner_id=client.id,
                    partner_type=PartnerType.CLIENT,
                    type=LedgerType.REFUND,
                    amount=float(ret.total_refund or 0.0),
                    balance_after=new_balance,
                    reference_id=str(ret.id),
                    description=f"Devolucion aprobada de venta {str(sale.id)[:8]}",
                    company_id=current_user.company_id,
                    created_by_id=current_user.id,
                )
            )
    
    storefront_order = await db.scalar(
        select(StorefrontOrder).where(
            StorefrontOrder.sale_id == sale.id,
            StorefrontOrder.is_active == True,
        )
    )
    storefront_is_paid = storefront_order and (storefront_order.payment_status or "pending").lower() in {
        "approved", "approved_partial",
    }
    if sale.payment_method != "CREDIT" and (not storefront_order or storefront_is_paid):
        ret.refund_status = "PENDING"
    else:
        ret.refund_status = "NOT_REQUIRED"

    ret.status = ReturnStatus.APPROVED
    ret.approved_at = datetime.now(timezone.utc)
    ret.approved_by = current_user.id
    
    await db.commit()
    
    # Re-fetch with eager loading
    result = await db.execute(
        select(ReturnOrder).options(*_return_options()).where(ReturnOrder.id == ret.id)
    )
    return result.scalars().first()


@router.post("/{return_id}/refund", response_model=schemas.ReturnOrderResponse)
async def register_manual_refund(
    return_id: uuid.UUID,
    refund_in: schemas.RefundConfirmation,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> Any:
    """Record a manual refund after a paid storefront return is approved."""
    reference = (refund_in.reference or "").strip()
    if len(reference) < 3:
        raise HTTPException(status_code=422, detail="La referencia del reembolso es obligatoria")

    ret = await db.scalar(
        select(ReturnOrder)
        .where(ReturnOrder.id == return_id, ReturnOrder.company_id == current_user.company_id)
        .with_for_update()
    )
    if not ret:
        raise HTTPException(status_code=404, detail="Return order not found")
    if ret.refund_status == "REFUNDED":
        result = await db.execute(select(ReturnOrder).options(*_return_options()).where(ReturnOrder.id == ret.id))
        return result.scalars().first()
    if ret.status != ReturnStatus.APPROVED:
        raise HTTPException(status_code=400, detail="La devolución debe estar aprobada antes de reembolsar")
    if ret.refund_status != "PENDING":
        raise HTTPException(status_code=409, detail="Esta devolución no requiere un reembolso online pendiente")

    storefront_order = await db.scalar(
        select(StorefrontOrder)
        .where(StorefrontOrder.sale_id == ret.sale_id, StorefrontOrder.is_active == True)
        .with_for_update()
    )
    if storefront_order and (storefront_order.payment_status or "").lower() not in {"approved", "approved_partial"}:
        raise HTTPException(status_code=409, detail="No hay un pago online aprobado asociado a esta devolución")

    now = datetime.now(timezone.utc)
    before = {
        "refund_status": ret.refund_status,
        "refund_reference": ret.refund_reference,
    }
    ret.refund_status = "REFUNDED"
    ret.refund_method = refund_in.method
    ret.refund_reference = reference
    ret.refund_processed_at = now
    ret.refund_processed_by = current_user.id
    if refund_in.notes and refund_in.notes.strip():
        ret.notes = f"{ret.notes}\nReembolso: {refund_in.notes.strip()}" if ret.notes else f"Reembolso: {refund_in.notes.strip()}"

    await log_activity(
        db,
        action="STOREFRONT_REFUND_RECORDED",
        entity_type="ReturnOrder",
        entity_id=ret.id,
        user_id=current_user.id,
        company_id=current_user.company_id,
        details={
            "before": before,
            "after": {"refund_status": ret.refund_status, "refund_reference": reference},
            "sale_id": str(ret.sale_id),
            "method": refund_in.method,
        },
    )
    await log_sale_event(
        db,
        sale_id=str(ret.sale_id),
        company_id=str(current_user.company_id),
        event_type="STOREFRONT_REFUND_RECORDED",
        title="Reembolso manual registrado",
        description="Se registró la referencia del reembolso asociado a la devolución aprobada.",
        status="success",
        provider=refund_in.method,
        reference=reference,
        metadata={"return_id": str(ret.id), "amount": float(ret.total_refund or 0.0)},
    )
    db.add(ret)
    await db.commit()

    if storefront_order and storefront_order.customer_email:
        try:
            await EmailService.send_email(
                storefront_order.customer_email,
                f"Reembolso registrado · Pedido #{str(ret.sale_id).split('-')[0].upper()}",
                (
                    f"<p>Registramos el reembolso de <strong>{escape(str(storefront_order.currency))} "
                    f"{float(ret.total_refund or 0):,.2f}</strong> para tu pedido "
                    f"<strong>#{escape(str(ret.sale_id).split('-')[0].upper())}</strong>.</p>"
                    f"<p>Referencia: <strong>{escape(reference)}</strong>.</p>"
                ),
            )
        except Exception:
            # The refund record is already durable; SMTP failure must not make
            # the operator repeat a financial action.
            pass

    result = await db.execute(select(ReturnOrder).options(*_return_options()).where(ReturnOrder.id == ret.id))
    return result.scalars().first()


@router.post("/{return_id}/reject", response_model=schemas.ReturnOrderResponse)
async def reject_return(
    return_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> Any:
    """Reject a return order."""
    result = await db.execute(
        select(ReturnOrder).options(*_return_options()).where(
            ReturnOrder.id == return_id,
            ReturnOrder.company_id == current_user.company_id,
        ).with_for_update()
    )
    ret = result.scalars().first()
    if not ret:
        raise HTTPException(status_code=404, detail="Return order not found")
    if ret.status != ReturnStatus.PENDING:
        raise HTTPException(status_code=400, detail=f"Return must be PENDING. Current: {ret.status.value}")
    
    ret.status = ReturnStatus.REJECTED
    await db.commit()
    await db.refresh(ret)
    return ret
