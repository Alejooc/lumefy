from typing import Annotated, Any, List
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import and_, func, or_, select
from app.core.database import get_db
from app.models.inventory import Inventory
from app.models.inventory_lot import InventoryLot
from app.models.inventory_location import InventoryLocation
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.branch import Branch
from app.models.warehouse import Warehouse
from app.models.user import User
from app.core import auth
from app.core.permissions import PermissionChecker
from app.schemas import inventory as schemas
import datetime

router = APIRouter()

from sqlalchemy.orm import selectinload

from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.services.storefront_collections import reconcile_products_collections
from app.models.inventory_transfer import InventoryTransfer, InventoryTransferLine, InventoryTransferStatus
from app.schemas.inventory_transfer import InventoryTransferCreate, InventoryTransferOut, InventoryTransferReceive
from app.services.inventory_transfers import validate_receipt, receipt_status
from datetime import datetime
from uuid import uuid4


async def _validate_company_product_and_branch(
    db: AsyncSession,
    *,
    product_id: str,
    branch_id: str,
    company_id: str,
    variant_id: str | None = None,
) -> None:
    product_result = await db.execute(
        select(Product).options(selectinload(Product.variants)).where(Product.id == product_id, Product.company_id == company_id)
    )
    product = product_result.scalars().first()
    if not product:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    if product.variants and not variant_id:
        raise HTTPException(status_code=400, detail=f"Selecciona una variante para '{product.name}'")
    if variant_id and not any(str(variant.id) == str(variant_id) for variant in product.variants):
        raise HTTPException(status_code=400, detail="La variante no pertenece al producto")

    branch_result = await db.execute(
        select(Branch.id).where(Branch.id == branch_id, Branch.company_id == company_id)
    )
    if not branch_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Sucursal no encontrada")

async def _validate_location(db: AsyncSession, branch_id: str, warehouse_id: str, location: str | None, company_id: str) -> None:
    if not location:
        return
    found = await db.scalar(select(InventoryLocation.id).where(
        InventoryLocation.branch_id == branch_id,
        InventoryLocation.warehouse_id == warehouse_id,
        InventoryLocation.code == location,
        InventoryLocation.company_id == company_id,
        InventoryLocation.is_active.is_(True),
    ))
    if not found:
        raise HTTPException(status_code=404, detail=f"Ubicación '{location}' no encontrada en la bodega")


async def _resolve_warehouse(db: AsyncSession, branch_id: str, warehouse_id: str | None, company_id: str) -> Warehouse:
    query = select(Warehouse).where(
        Warehouse.branch_id == branch_id,
        Warehouse.company_id == company_id,
        Warehouse.is_active.is_(True),
    )
    if warehouse_id:
        query = query.where(Warehouse.id == warehouse_id)
    else:
        query = query.where(Warehouse.is_default.is_(True))
    warehouse = await db.scalar(query)
    if not warehouse:
        raise HTTPException(status_code=404, detail="Bodega no encontrada para la sucursal")
    return warehouse


def _transfer_code() -> str:
    return f"TR-{datetime.utcnow():%Y%m%d}-{uuid4().hex[:8].upper()}"


@router.post("/transfers", response_model=InventoryTransferOut, status_code=201)
async def create_inventory_transfer(
    payload: InventoryTransferCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """Create a draft transfer. Stock changes only when it is dispatched."""
    company_id = str(current_user.company_id)
    if payload.source_branch_id == payload.destination_branch_id and payload.source_warehouse_id == payload.destination_warehouse_id:
        raise HTTPException(status_code=422, detail="Las bodegas de origen y destino deben ser distintas")
    source = await _resolve_warehouse(db, str(payload.source_branch_id), str(payload.source_warehouse_id), company_id)
    destination = await _resolve_warehouse(db, str(payload.destination_branch_id), str(payload.destination_warehouse_id), company_id)
    if source.id == destination.id:
        raise HTTPException(status_code=422, detail="Las bodegas de origen y destino deben ser distintas")

    transfer = InventoryTransfer(
        code=_transfer_code(), source_branch_id=source.branch_id, source_warehouse_id=source.id,
        destination_branch_id=destination.branch_id, destination_warehouse_id=destination.id,
        status=InventoryTransferStatus.DRAFT, notes=payload.notes, company_id=current_user.company_id,
        created_by_id=current_user.id,
        lines=[],
    )
    for line_in in payload.lines:
        await _validate_company_product_and_branch(
            db, product_id=str(line_in.product_id), branch_id=str(source.branch_id),
            company_id=company_id, variant_id=str(line_in.variant_id) if line_in.variant_id else None,
        )
        product = await db.scalar(select(Product).where(Product.id == line_in.product_id, Product.company_id == current_user.company_id))
        transfer.lines.append(InventoryTransferLine(
            product_id=line_in.product_id, variant_id=line_in.variant_id, quantity=line_in.quantity,
            received_quantity=0, unit_cost=float(product.cost or 0), company_id=current_user.company_id,
            created_by_id=current_user.id,
        ))
    db.add(transfer)
    await db.commit()
    await db.refresh(transfer)
    return transfer


@router.get("/transfers", response_model=list[InventoryTransferOut])
async def list_inventory_transfers(
    status: InventoryTransferStatus | None = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int | None, Query(ge=1, le=500)] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    query = select(InventoryTransfer).where(InventoryTransfer.company_id == current_user.company_id).order_by(
        InventoryTransfer.created_at.desc(), InventoryTransfer.id.desc()
    ).offset(skip)
    if status:
        query = query.where(InventoryTransfer.status == status)
    term = (search or "").strip()
    if term:
        branches = select(Branch.id).where(Branch.company_id == current_user.company_id, Branch.name.icontains(term, autoescape=True))
        warehouses = select(Warehouse.id).where(Warehouse.company_id == current_user.company_id, Warehouse.name.icontains(term, autoescape=True))
        products = select(Product.id).where(Product.company_id == current_user.company_id, Product.name.icontains(term, autoescape=True))
        query = query.where(or_(
            InventoryTransfer.code.icontains(term, autoescape=True),
            InventoryTransfer.source_branch_id.in_(branches), InventoryTransfer.destination_branch_id.in_(branches),
            InventoryTransfer.source_warehouse_id.in_(warehouses), InventoryTransfer.destination_warehouse_id.in_(warehouses),
            InventoryTransfer.lines.any(InventoryTransferLine.product_id.in_(products)),
        ))
    if limit is not None:
        query = query.limit(limit)
    transfers = (await db.scalars(query.options(selectinload(InventoryTransfer.lines)))).all()
    if not transfers:
        return []

    branch_ids = {transfer.source_branch_id for transfer in transfers} | {transfer.destination_branch_id for transfer in transfers}
    warehouse_ids = {transfer.source_warehouse_id for transfer in transfers} | {transfer.destination_warehouse_id for transfer in transfers}
    product_ids = {line.product_id for transfer in transfers for line in transfer.lines}
    variant_ids = {line.variant_id for transfer in transfers for line in transfer.lines if line.variant_id}

    # Resolve human labels in tenant-scoped bulk queries rather than exposing opaque IDs
    # or issuing one query per transfer/line.
    branch_rows = await db.execute(select(Branch.id, Branch.name).where(
        Branch.company_id == current_user.company_id, Branch.id.in_(branch_ids)
    ))
    warehouse_rows = await db.execute(select(Warehouse.id, Warehouse.name).where(
        Warehouse.company_id == current_user.company_id, Warehouse.id.in_(warehouse_ids)
    ))
    product_rows = await db.execute(select(Product.id, Product.name).where(
        Product.company_id == current_user.company_id, Product.id.in_(product_ids)
    ))
    variant_rows = await db.execute(select(ProductVariant.id, ProductVariant.name).where(
        ProductVariant.company_id == current_user.company_id, ProductVariant.id.in_(variant_ids)
    )) if variant_ids else []
    branch_names = {str(row.id): row.name for row in branch_rows}
    warehouse_names = {str(row.id): row.name for row in warehouse_rows}
    product_names = {str(row.id): row.name for row in product_rows}
    variant_names = {str(row.id): row.name for row in variant_rows}

    payloads = []
    for transfer in transfers:
        payload = InventoryTransferOut.model_validate(transfer).model_dump(mode="json")
        payload.update({
            "source_branch_name": branch_names.get(str(transfer.source_branch_id)),
            "source_warehouse_name": warehouse_names.get(str(transfer.source_warehouse_id)),
            "destination_branch_name": branch_names.get(str(transfer.destination_branch_id)),
            "destination_warehouse_name": warehouse_names.get(str(transfer.destination_warehouse_id)),
        })
        for line_payload, line in zip(payload["lines"], transfer.lines):
            line_payload["product_name"] = product_names.get(str(line.product_id))
            line_payload["variant_name"] = variant_names.get(str(line.variant_id)) if line.variant_id else None
        payloads.append(payload)
    return payloads


@router.post("/transfers/{transfer_id}/dispatch", response_model=InventoryTransferOut)
async def dispatch_inventory_transfer(
    transfer_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    transfer = await db.scalar(select(InventoryTransfer).where(
        InventoryTransfer.id == transfer_id, InventoryTransfer.company_id == current_user.company_id
    ).options(selectinload(InventoryTransfer.lines)).with_for_update())
    if not transfer:
        raise HTTPException(status_code=404, detail="Traslado no encontrado")
    if transfer.status != InventoryTransferStatus.DRAFT:
        raise HTTPException(status_code=409, detail="Solo se puede despachar un traslado en borrador")
    try:
        # Product row locks serialize stock-row creation/dispatch for each SKU, including empty warehouses.
        for product_id in sorted({line.product_id for line in transfer.lines}, key=str):
            product = await db.scalar(select(Product).where(
                Product.id == product_id, Product.company_id == current_user.company_id
            ).with_for_update())
            if not product:
                raise HTTPException(status_code=404, detail="Producto no encontrado")
        for line in transfer.lines:
            inventory = await db.scalar(select(Inventory).where(
                Inventory.product_id == line.product_id,
                Inventory.variant_id == line.variant_id if line.variant_id else Inventory.variant_id.is_(None),
                Inventory.branch_id == transfer.source_branch_id,
                Inventory.warehouse_id == transfer.source_warehouse_id,
                Inventory.company_id == current_user.company_id,
            ).with_for_update())
            available = (inventory.quantity - inventory.reserved_quantity) if inventory else 0
            if available < line.quantity:
                raise HTTPException(status_code=409, detail=f"Stock insuficiente para {line.product_id}. Disponible: {available:g}")
            previous = inventory.quantity
            inventory.quantity -= line.quantity
            db.add(InventoryMovement(
                product_id=line.product_id, variant_id=line.variant_id, branch_id=transfer.source_branch_id,
                warehouse_id=transfer.source_warehouse_id, user_id=current_user.id, company_id=current_user.company_id,
                type=MovementType.TRF, quantity=-line.quantity, previous_stock=previous,
                new_stock=inventory.quantity, unit_cost=line.unit_cost, reference_id=str(transfer.id),
                reason=f"Despacho {transfer.code} hacia bodega {transfer.destination_warehouse_id}",
            ))
            destination_stock = await db.scalar(select(Inventory).where(
                Inventory.product_id == line.product_id,
                Inventory.variant_id == line.variant_id if line.variant_id else Inventory.variant_id.is_(None),
                Inventory.branch_id == transfer.destination_branch_id,
                Inventory.warehouse_id == transfer.destination_warehouse_id,
                Inventory.company_id == current_user.company_id,
            ).with_for_update())
            if destination_stock is None:
                db.add(Inventory(
                    product_id=line.product_id, variant_id=line.variant_id, branch_id=transfer.destination_branch_id,
                    warehouse_id=transfer.destination_warehouse_id, company_id=current_user.company_id,
                    quantity=0, reserved_quantity=0, average_cost=line.unit_cost,
                ))
        transfer.status = InventoryTransferStatus.IN_TRANSIT
        transfer.dispatched_by_id = current_user.id
        transfer.dispatched_at = datetime.utcnow()
        transfer.updated_by_id = current_user.id
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    await db.refresh(transfer)
    return transfer


@router.post("/transfers/{transfer_id}/receive", response_model=InventoryTransferOut)
async def receive_inventory_transfer(
    transfer_id: str,
    payload: InventoryTransferReceive,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    transfer = await db.scalar(select(InventoryTransfer).where(
        InventoryTransfer.id == transfer_id, InventoryTransfer.company_id == current_user.company_id
    ).options(selectinload(InventoryTransfer.lines)).with_for_update())
    if not transfer:
        raise HTTPException(status_code=404, detail="Traslado no encontrado")
    if transfer.status not in (InventoryTransferStatus.IN_TRANSIT, InventoryTransferStatus.PARTIALLY_RECEIVED):
        raise HTTPException(status_code=409, detail="El traslado no tiene cantidades pendientes por recibir")
    try:
        validated = validate_receipt(transfer, [(str(line.line_id), line.quantity) for line in payload.lines])
        for product_id in sorted({line.product_id for line, _ in validated}, key=str):
            await db.scalar(select(Product.id).where(
                Product.id == product_id, Product.company_id == current_user.company_id
            ).with_for_update())
        for line, received_quantity in validated:
            stock = await db.scalar(select(Inventory).where(
                Inventory.product_id == line.product_id,
                Inventory.variant_id == line.variant_id if line.variant_id else Inventory.variant_id.is_(None),
                Inventory.branch_id == transfer.destination_branch_id,
                Inventory.warehouse_id == transfer.destination_warehouse_id,
                Inventory.company_id == current_user.company_id,
            ).with_for_update())
            if stock is None:
                raise HTTPException(status_code=409, detail="No existe el saldo de destino creado al despachar")
            previous = stock.quantity
            stock.quantity += received_quantity
            if stock.quantity > 0:
                stock.average_cost = ((previous * stock.average_cost) + (received_quantity * line.unit_cost)) / stock.quantity
            line.received_quantity += received_quantity
            db.add(InventoryMovement(
                product_id=line.product_id, variant_id=line.variant_id, branch_id=transfer.destination_branch_id,
                warehouse_id=transfer.destination_warehouse_id, user_id=current_user.id, company_id=current_user.company_id,
                type=MovementType.TRF, quantity=received_quantity, previous_stock=previous,
                new_stock=stock.quantity, unit_cost=line.unit_cost, reference_id=str(transfer.id),
                reason=f"Recepción {transfer.code} ({received_quantity:g}) desde bodega {transfer.source_warehouse_id}",
            ))
        transfer.status = receipt_status(transfer.lines)
        if transfer.status == InventoryTransferStatus.RECEIVED:
            transfer.received_by_id = current_user.id
            transfer.received_at = datetime.utcnow()
        transfer.updated_by_id = current_user.id
        await db.commit()
    except Exception:
        await db.rollback()
        raise
    await db.refresh(transfer)
    return transfer


@router.post("/transfers/{transfer_id}/cancel", response_model=InventoryTransferOut)
async def cancel_inventory_transfer(
    transfer_id: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    transfer = await db.scalar(select(InventoryTransfer).where(
        InventoryTransfer.id == transfer_id, InventoryTransfer.company_id == current_user.company_id
    ).options(selectinload(InventoryTransfer.lines)).with_for_update())
    if not transfer:
        raise HTTPException(status_code=404, detail="Traslado no encontrado")
    if transfer.status != InventoryTransferStatus.DRAFT:
        raise HTTPException(status_code=409, detail="Solo se puede cancelar un borrador; un traslado despachado requiere devolución trazable")
    transfer.status = InventoryTransferStatus.CANCELLED
    transfer.cancelled_at = datetime.utcnow()
    transfer.updated_by_id = current_user.id
    await db.commit()
    await db.refresh(transfer)
    return transfer

def _inventory_search(query, search: str | None):
    term = (search or "").strip()
    if not term:
        return query
    return query.where(or_(
        Inventory.product.has(or_(Product.name.icontains(term, autoescape=True),
                                  Product.sku.icontains(term, autoescape=True),
                                  Product.barcode.icontains(term, autoescape=True))),
        Inventory.variant.has(or_(ProductVariant.name.icontains(term, autoescape=True),
                                  ProductVariant.sku.icontains(term, autoescape=True),
                                  ProductVariant.barcode.icontains(term, autoescape=True))),
        Inventory.location.icontains(term, autoescape=True),
        Inventory.batch_number.icontains(term, autoescape=True),
        Inventory.branch.has(Branch.name.icontains(term, autoescape=True)),
        Inventory.warehouse.has(Warehouse.name.icontains(term, autoescape=True)),
    ))


@router.get("/", response_model=List[schemas.Inventory])
async def read_inventory(
    db: AsyncSession = Depends(get_db),
    branch_id: str = None,
    warehouse_id: str = None,
    product_id: str = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int | None, Query(ge=1, le=500)] = None,
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    """
    Retrieve current stock. Use filters needed.
    """
    query = select(Inventory).options(
        selectinload(Inventory.product).options(
            selectinload(Product.images),
            selectinload(Product.variants),
            selectinload(Product.brand),
            selectinload(Product.unit_of_measure),
            selectinload(Product.purchase_uom),
            selectinload(Product.category)
        ),
        selectinload(Inventory.variant),
        selectinload(Inventory.branch),
        selectinload(Inventory.warehouse),
    ).join(Branch, Inventory.branch_id == Branch.id).where(
        Branch.company_id == current_user.company_id
    )
    
    if branch_id:
        query = query.where(Inventory.branch_id == branch_id)
    if warehouse_id:
        query = query.where(Inventory.warehouse_id == warehouse_id)
    if product_id:
        query = query.where(Inventory.product_id == product_id)
    
    query = _inventory_search(query, search).order_by(Inventory.id).offset(skip)
    if limit is not None:
        query = query.limit(limit)
    result = await db.execute(query)
    return result.scalars().all()

@router.get("/export")
async def export_inventory(
    db: AsyncSession = Depends(get_db),
    format: str = "excel",
    branch_id: str = None,
    warehouse_id: str = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    """Export inventory to Excel or CSV."""
    from app.services.export_service import ExportService

    query = select(Inventory).options(
        selectinload(Inventory.product),
        selectinload(Inventory.branch),
    ).join(Branch, Inventory.branch_id == Branch.id).where(
        Branch.company_id == current_user.company_id
    )
    if branch_id:
        query = query.where(Inventory.branch_id == branch_id)
    if warehouse_id:
        query = query.where(Inventory.warehouse_id == warehouse_id)

    result = await db.execute(_inventory_search(query, search).order_by(Inventory.id))
    items = result.scalars().all()

    columns = {
        "product_name": "Producto",
        "product_sku": "SKU",
        "branch_name": "Sucursal",
        "quantity": "Cantidad",
        "min_quantity": "Stock Mínimo",
        "max_quantity": "Stock Máximo",
    }

    rows = []
    for inv in items:
        rows.append({
            "product_name": inv.product.name if inv.product else "",
            "product_sku": inv.product.sku if inv.product else "",
            "branch_name": inv.branch.name if inv.branch else "",
            "quantity": float(inv.quantity) if inv.quantity else 0,
            "min_quantity": float(inv.min_quantity) if getattr(inv, "min_quantity", None) else 0,
            "max_quantity": float(inv.max_quantity) if getattr(inv, "max_quantity", None) else 0,
        })

    if format == "csv":
        return ExportService.to_csv_response(rows, columns, filename="inventario")
    return ExportService.to_excel_response(rows, columns, filename="inventario")


@router.get("/replenishment")
async def get_replenishment_suggestions(
    db: AsyncSession = Depends(get_db),
    branch_id: str = None,
    warehouse_id: str = None,
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    """List tracked products that have reached their configured minimum stock."""
    inventory_join = and_(
        Inventory.product_id == Product.id,
        Inventory.branch_id == Branch.id,
    )
    if warehouse_id:
        inventory_join = and_(inventory_join, Inventory.warehouse_id == warehouse_id)
    query = (
        select(
            Product,
            Branch,
            func.coalesce(func.sum(Inventory.quantity - Inventory.reserved_quantity), 0.0),
        )
        .select_from(Product)
        .join(Branch, Branch.company_id == Product.company_id)
        .outerjoin(
            Inventory,
            inventory_join,
        )
        .group_by(Product.id, Branch.id)
        .where(
            Product.company_id == current_user.company_id,
            Product.track_inventory.is_(True),
            Product.min_stock > 0,
        )
        .order_by(Product.name, Branch.name)
    )
    if branch_id:
        query = query.where(Branch.id == branch_id)
    result = await db.execute(query)
    suggestions = []
    for product, branch, quantity in result.all():
        current_qty = float(quantity or 0)
        if current_qty > product.min_stock:
            continue
        target_qty = float(product.min_stock) * 2
        suggestions.append({
            "product_id": str(product.id),
            "product_name": product.name,
            "sku": product.sku,
            "branch_id": str(branch.id),
            "branch_name": branch.name,
            "current_quantity": current_qty,
            "minimum_quantity": float(product.min_stock),
            "suggested_quantity": max(float(product.min_stock) - current_qty, target_qty - current_qty),
        })
    return suggestions


@router.get("/valuation")
async def get_inventory_valuation(
    db: AsyncSession = Depends(get_db),
    branch_id: str = None,
    warehouse_id: str = None,
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    """Return inventory value by branch using the current weighted-average cost."""
    inventory_join = Inventory.branch_id == Branch.id
    if warehouse_id:
        inventory_join = and_(inventory_join, Inventory.warehouse_id == warehouse_id)
    query = (
        select(
            Branch.id,
            Branch.name,
            func.coalesce(func.sum(Inventory.quantity * Inventory.average_cost), 0.0),
            func.coalesce(func.sum(Inventory.quantity), 0.0),
        )
        .select_from(Branch)
        .outerjoin(Inventory, inventory_join)
        .where(Branch.company_id == current_user.company_id)
        .group_by(Branch.id, Branch.name)
        .order_by(Branch.name)
    )
    if branch_id:
        query = query.where(Branch.id == branch_id)
    result = await db.execute(query)
    branches = [
        {
            "branch_id": str(id),
            "branch_name": name,
            "stock_quantity": float(quantity or 0),
            "inventory_value": float(value or 0),
        }
        for id, name, value, quantity in result.all()
    ]
    return {
        "branches": branches,
        "total_value": sum(branch["inventory_value"] for branch in branches),
    }


@router.get("/lots")
async def read_inventory_lots(
    db: AsyncSession = Depends(get_db),
    branch_id: str = None,
    product_id: str = None,
    search: str | None = Query(None, max_length=120),
    skip: int = Query(0, ge=0),
    limit: int | None = Query(None, ge=1, le=500),
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    """Traceable lot and serial balances, including expiry information."""
    query = select(InventoryLot).options(
        selectinload(InventoryLot.product),
        selectinload(InventoryLot.branch),
    ).join(Branch, InventoryLot.branch_id == Branch.id).where(
        InventoryLot.company_id == current_user.company_id,
        InventoryLot.quantity > 0,
    ).order_by(InventoryLot.expiry_date.asc().nullslast(), InventoryLot.created_at.asc())
    if branch_id:
        query = query.where(InventoryLot.branch_id == branch_id)
    if product_id:
        query = query.where(InventoryLot.product_id == product_id)
    if search and search.strip():
        term = search.strip()
        query = query.where(or_(InventoryLot.lot_number.icontains(term, autoescape=True),
            InventoryLot.serial_number.icontains(term, autoescape=True),
            InventoryLot.product.has(or_(Product.name.icontains(term, autoescape=True), Product.sku.icontains(term, autoescape=True))),
            InventoryLot.branch.has(Branch.name.icontains(term, autoescape=True))))
    query = query.order_by(InventoryLot.id).offset(skip)
    if limit is not None:
        query = query.limit(limit)
    result = await db.execute(query)
    return [
        {
            "id": str(lot.id),
            "product_id": str(lot.product_id),
            "product_name": lot.product.name if lot.product else "",
            "branch_id": str(lot.branch_id),
            "branch_name": lot.branch.name if lot.branch else "",
            "lot_number": lot.lot_number,
            "serial_number": lot.serial_number,
            "quantity": lot.quantity,
            "expiry_date": lot.expiry_date.isoformat() if lot.expiry_date else None,
            "unit_cost": lot.unit_cost,
            "source_reference": lot.source_reference,
        }
        for lot in result.scalars().all()
    ]

@router.post("/movement", response_model=schemas.Movement)
async def create_movement(
    *,
    db: AsyncSession = Depends(get_db),
    movement_in: schemas.MovementCreate,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """Register a stock movement. Transfers must use the auditable transfer workflow."""
    if movement_in.type == MovementType.TRF:
        raise HTTPException(status_code=422, detail="Usa el flujo de traslados para despachar y recibir inventario con trazabilidad")
    if movement_in.quantity == 0:
        raise HTTPException(status_code=400, detail="La cantidad del movimiento debe ser distinta de cero")
    if movement_in.unit_cost is not None and movement_in.unit_cost < 0:
        raise HTTPException(status_code=400, detail="El costo unitario no puede ser negativo")

    company_id = str(current_user.company_id)
    await _validate_company_product_and_branch(
        db, product_id=str(movement_in.product_id), branch_id=str(movement_in.branch_id),
        company_id=company_id, variant_id=str(movement_in.variant_id) if movement_in.variant_id else None,
    )
    warehouse = await _resolve_warehouse(
        db, str(movement_in.branch_id), str(movement_in.warehouse_id) if movement_in.warehouse_id else None, company_id
    )
    await _validate_location(db, str(movement_in.branch_id), str(warehouse.id), movement_in.location, company_id)
    product = await db.scalar(select(Product).where(
        Product.id == movement_in.product_id, Product.company_id == current_user.company_id
    ))
    inventory_item = await db.scalar(select(Inventory).where(
        Inventory.product_id == movement_in.product_id,
        Inventory.variant_id == movement_in.variant_id if movement_in.variant_id else Inventory.variant_id.is_(None),
        Inventory.branch_id == movement_in.branch_id,
        Inventory.warehouse_id == warehouse.id,
        Inventory.company_id == current_user.company_id,
    ).with_for_update())
    previous_stock = inventory_item.quantity if inventory_item else 0.0
    if movement_in.type == MovementType.IN:
        final_change = abs(movement_in.quantity)
    elif movement_in.type == MovementType.OUT:
        final_change = -abs(movement_in.quantity)
    else:
        final_change = movement_in.quantity
    new_stock = previous_stock + final_change
    reserved_quantity = inventory_item.reserved_quantity if inventory_item else 0.0
    if new_stock < reserved_quantity:
        raise HTTPException(status_code=400, detail=f"El movimiento usaría stock reservado. Disponible: {previous_stock - reserved_quantity:g}")
    if inventory_item is None:
        inventory_item = Inventory(
            product_id=movement_in.product_id, variant_id=movement_in.variant_id,
            branch_id=movement_in.branch_id, warehouse_id=warehouse.id,
            quantity=0, average_cost=0, company_id=current_user.company_id,
        )
        db.add(inventory_item)
    movement_cost = inventory_item.average_cost
    if final_change > 0:
        movement_cost = movement_in.unit_cost if movement_in.unit_cost is not None else (product.cost or 0)
        if new_stock > 0:
            inventory_item.average_cost = ((previous_stock * inventory_item.average_cost) + (final_change * movement_cost)) / new_stock
    inventory_item.quantity = new_stock
    if movement_in.location:
        inventory_item.location = movement_in.location
    movement = InventoryMovement(
        product_id=movement_in.product_id, variant_id=movement_in.variant_id,
        branch_id=movement_in.branch_id, warehouse_id=warehouse.id, user_id=current_user.id,
        type=movement_in.type, quantity=final_change, previous_stock=previous_stock,
        new_stock=new_stock, reason=movement_in.reason, reference_id=movement_in.reference_id,
        company_id=current_user.company_id, unit_cost=movement_cost,
    )
    db.add(movement)
    try:
        await reconcile_products_collections(
            db, company_id=current_user.company_id, product_ids=[movement_in.product_id], user_id=current_user.id,
        )
        await db.commit()
        await db.refresh(movement)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail=str(exc))
    query = select(InventoryMovement).options(
        selectinload(InventoryMovement.product).options(
            selectinload(Product.images), selectinload(Product.variants), selectinload(Product.brand),
            selectinload(Product.unit_of_measure), selectinload(Product.purchase_uom), selectinload(Product.category),
        ),
        selectinload(InventoryMovement.variant), selectinload(InventoryMovement.branch), selectinload(InventoryMovement.user),
    ).where(InventoryMovement.id == movement.id)
    return (await db.execute(query)).scalars().first()
@router.get("/movements", response_model=List[schemas.Movement])
async def read_movements(
    db: AsyncSession = Depends(get_db),
    product_id: str = None,
    branch_id: str = None,
    skip: int = Query(default=0, ge=0),
    limit: int = Query(default=50, ge=1, le=500),
    movement_type: MovementType | None = None,
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    """
    Get movement history.
    """
    query = select(InventoryMovement).options(
        selectinload(InventoryMovement.product).options(
            selectinload(Product.images),
            selectinload(Product.variants),
            selectinload(Product.brand),
            selectinload(Product.unit_of_measure),
            selectinload(Product.purchase_uom),
            selectinload(Product.category)
        ),
        selectinload(InventoryMovement.variant),
        selectinload(InventoryMovement.branch),
        selectinload(InventoryMovement.user)

    ).join(Branch, InventoryMovement.branch_id == Branch.id).where(
        Branch.company_id == current_user.company_id
    ).order_by(InventoryMovement.created_at.desc(), InventoryMovement.id.desc()).offset(skip).limit(limit)
    
    if product_id:
        query = query.where(InventoryMovement.product_id == product_id)
    if branch_id:
        query = query.where(InventoryMovement.branch_id == branch_id)
    if movement_type:
        query = query.where(InventoryMovement.type == movement_type)
        
    result = await db.execute(query)
    return result.scalars().all()
