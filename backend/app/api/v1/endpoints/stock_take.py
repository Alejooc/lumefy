from typing import Any, List
from uuid import UUID
from math import isclose
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func, or_, cast, String
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import selectinload
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.models.stock_take import StockTake, StockTakeItem, StockTakeStatus
from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.product import Product
from app.models.branch import Branch
from app.models.warehouse import Warehouse
from app.models.user import User
from app.core.permissions import PermissionChecker
from app.schemas import stock_take as schemas
from app.services.inventory_stock import lock_sale_inventory

router = APIRouter()


@router.get("/", response_model=List[schemas.StockTakeSummary])
async def list_stock_takes(
    db: AsyncSession = Depends(get_db),
    search: str | None = Query(default=None, max_length=120),
    status: StockTakeStatus | None = None,
    skip: int = Query(default=0, ge=0),
    limit: int | None = Query(default=None, ge=1, le=500),
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    """List all stock takes for this company."""
    item_count = select(func.count(StockTakeItem.id)).where(
        StockTakeItem.stock_take_id == StockTake.id,
        StockTakeItem.company_id == current_user.company_id,
    ).scalar_subquery()
    query = select(StockTake, item_count).options(
        selectinload(StockTake.branch), selectinload(StockTake.warehouse)
    ).where(
        StockTake.company_id == current_user.company_id
    ).order_by(StockTake.created_at.desc(), StockTake.id.desc()).offset(skip)
    if status:
        query = query.where(StockTake.status == status)
    term = (search or "").strip()
    if term:
        branches = select(Branch.id).where(Branch.company_id == current_user.company_id, Branch.name.icontains(term, autoescape=True))
        warehouses = select(Warehouse.id).where(Warehouse.company_id == current_user.company_id, Warehouse.name.icontains(term, autoescape=True))
        query = query.where(or_(StockTake.branch_id.in_(branches), StockTake.warehouse_id.in_(warehouses),
                                cast(StockTake.id, String).istartswith(term, autoescape=True)))
    if limit is not None:
        query = query.limit(limit)

    result = await db.execute(query)
    takes = result.all()

    # Add item_count manually
    summaries = []
    for take, count in takes:
        summary = schemas.StockTakeSummary(
            id=take.id,
            branch_id=take.branch_id,
            warehouse_id=take.warehouse_id,
            status=take.status,
            notes=take.notes,
            created_at=take.created_at,
            branch=take.branch,
            warehouse=take.warehouse,
            item_count=count
        )
        summaries.append(summary)

    return summaries


@router.post("/", response_model=schemas.StockTake)
async def create_stock_take(
    *,
    db: AsyncSession = Depends(get_db),
    stock_take_in: schemas.StockTakeCreate,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """
    Create a new stock take for a branch.
    Includes every tracked product, even if its current system stock is zero.
    """
    branch_result = await db.execute(
        select(Branch.id).where(
            Branch.id == stock_take_in.branch_id,
            Branch.company_id == current_user.company_id,
        )
    )
    if not branch_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Sucursal no encontrada")

    warehouse_query = select(Warehouse).where(
        Warehouse.company_id == current_user.company_id,
        Warehouse.branch_id == stock_take_in.branch_id,
        Warehouse.is_active.is_(True),
    )
    if stock_take_in.warehouse_id:
        warehouse_query = warehouse_query.where(Warehouse.id == stock_take_in.warehouse_id)
    else:
        warehouse_query = warehouse_query.where(Warehouse.is_default.is_(True))
    warehouse = (await db.execute(warehouse_query)).scalars().first()
    if not warehouse:
        raise HTTPException(status_code=409, detail="Selecciona una bodega activa de la sucursal")

    # Create the stock take header
    stock_take = StockTake(
        branch_id=stock_take_in.branch_id,
        warehouse_id=warehouse.id,
        user_id=current_user.id,
        company_id=current_user.company_id,
        status=StockTakeStatus.IN_PROGRESS,
        notes=stock_take_in.notes
    )
    db.add(stock_take)
    await db.flush()

    # Load all tracked products and map their current stock at this branch.  A
    # zero-stock product must be countable too: it is how an operator records
    # stock that was found but never registered in the system.
    inv_query = select(Inventory).where(
        Inventory.branch_id == stock_take_in.branch_id,
        Inventory.company_id == current_user.company_id,
        Inventory.warehouse_id == warehouse.id,
    )
    inv_result = await db.execute(inv_query)
    quantities_by_product = {
        (inventory.product_id, inventory.variant_id): inventory.quantity
        for inventory in inv_result.scalars().all()
    }
    product_result = await db.execute(
        select(Product).options(selectinload(Product.variants)).where(
            Product.company_id == current_user.company_id,
            Product.track_inventory.is_(True),
        )
    )

    for product in product_result.scalars().all():
        variant_ids = [variant.id for variant in product.variants] if product.variants else [None]
        for variant_id in variant_ids:
            db.add(StockTakeItem(
                stock_take_id=stock_take.id,
                product_id=product.id,
                variant_id=variant_id,
                system_qty=quantities_by_product.get((product.id, variant_id), 0.0),
                counted_qty=None,
                difference=0.0,
                company_id=current_user.company_id,
            ))

    await db.commit()

    # Reload with relationships
    return await _get_stock_take_detail(db, stock_take.id, current_user.company_id)


@router.get("/{stock_take_id}", response_model=schemas.StockTake)
async def get_stock_take(
    stock_take_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("view_inventory")),
) -> Any:
    """Get a stock take with all its items."""
    take = await _get_stock_take_detail(db, stock_take_id, current_user.company_id)
    if not take:
        raise HTTPException(status_code=404, detail="Stock take not found")
    return take


@router.put("/{stock_take_id}/count", response_model=schemas.StockTake)
async def update_counts(
    stock_take_id: UUID,
    *,
    db: AsyncSession = Depends(get_db),
    count_in: schemas.StockTakeCountUpdate,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """Update counted quantities for items in a stock take."""
    # Verify stock take exists and is in progress
    result = await db.execute(
        select(StockTake).where(StockTake.id == stock_take_id, StockTake.company_id == current_user.company_id).with_for_update()
    )
    stock_take = result.scalars().first()
    if not stock_take:
        raise HTTPException(status_code=404, detail="Stock take not found")
    if stock_take.status != StockTakeStatus.IN_PROGRESS:
        raise HTTPException(status_code=400, detail="Stock take is not in progress")

    if len({item.id for item in count_in.items}) != len(count_in.items):
        raise HTTPException(status_code=400, detail="No repitas líneas de conteo")
    if any(item.counted_qty is not None and item.counted_qty < 0 for item in count_in.items):
        raise HTTPException(status_code=400, detail="La cantidad contada no puede ser negativa")
    item_ids = [item.id for item in count_in.items]
    stored_items = (await db.scalars(select(StockTakeItem).where(
        StockTakeItem.id.in_(item_ids), StockTakeItem.stock_take_id == stock_take_id,
        StockTakeItem.company_id == current_user.company_id,
    ))).all()
    by_id = {item.id: item for item in stored_items}
    if len(by_id) != len(item_ids):
        raise HTTPException(status_code=404, detail="Línea de conteo no encontrada")
    for item_update in count_in.items:
        item = by_id[item_update.id]
        item.counted_qty = item_update.counted_qty
        item.difference = item_update.counted_qty - item.system_qty if item_update.counted_qty is not None else 0

    await db.commit()
    return await _get_stock_take_detail(db, stock_take_id, current_user.company_id)


@router.post("/{stock_take_id}/apply", response_model=schemas.StockTake)
async def apply_stock_take(
    stock_take_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """
    Apply the stock take: generate ADJ movements for all items with differences.
    """
    result = await db.execute(
        select(StockTake).where(StockTake.id == stock_take_id, StockTake.company_id == current_user.company_id).with_for_update()
    )
    stock_take = result.scalars().first()
    if not stock_take:
        raise HTTPException(status_code=404, detail="Stock take not found")
    if stock_take.status != StockTakeStatus.IN_PROGRESS:
        raise HTTPException(status_code=400, detail="Stock take is not in progress")
    if not stock_take.warehouse_id:
        raise HTTPException(status_code=409, detail="Este conteo anterior no identifica una bodega. Crea uno nuevo con una bodega.")

    warehouse = (await db.execute(select(Warehouse.id).where(
        Warehouse.id == stock_take.warehouse_id,
        Warehouse.company_id == current_user.company_id,
        Warehouse.branch_id == stock_take.branch_id,
        Warehouse.is_active.is_(True),
    ))).scalar_one_or_none()
    if not warehouse:
        raise HTTPException(status_code=409, detail="La bodega del conteo ya no está activa")

    # Load items
    items_result = await db.execute(
        select(StockTakeItem).options(selectinload(StockTakeItem.product)).where(
            StockTakeItem.stock_take_id == stock_take_id, StockTakeItem.company_id == current_user.company_id
        ).order_by(StockTakeItem.product_id, StockTakeItem.variant_id)
    )
    items = items_result.scalars().all()
    if not any(item.counted_qty is not None for item in items):
        raise HTTPException(status_code=400, detail="Guarda al menos una cantidad contada antes de aplicar")

    for item in items:
        if item.counted_qty is None:
            continue  # Skip uncounted items
        # Get current inventory
        inv = await lock_sale_inventory(
            db, company_id=current_user.company_id, branch_id=stock_take.branch_id,
            warehouse_id=stock_take.warehouse_id, product_id=item.product_id, variant_id=item.variant_id,
        )

        previous_stock = inv.quantity if inv else 0.0
        if not isclose(previous_stock, item.system_qty, rel_tol=1e-9, abs_tol=1e-9):
            raise HTTPException(status_code=409, detail="El stock cambió desde que se inició el conteo. Cancela y crea uno nuevo.")
        new_stock = item.counted_qty
        reserved_quantity = inv.reserved_quantity if inv else 0.0
        if new_stock < reserved_quantity:
            raise HTTPException(
                status_code=400,
                detail=f"El conteo de '{item.product.name}' queda por debajo de las unidades reservadas ({reserved_quantity:g})",
            )
        adjustment_qty = new_stock - previous_stock
        if adjustment_qty == 0:
            continue  # No adjustment needed

        # Update inventory
        if inv:
            inv.quantity = new_stock
        else:
            inv = Inventory(
                product_id=item.product_id,
                variant_id=item.variant_id,
                branch_id=stock_take.branch_id,
                warehouse_id=stock_take.warehouse_id,
                quantity=new_stock,
                company_id=current_user.company_id,
            )
            db.add(inv)

        # Create ADJ movement
        movement = InventoryMovement(
            product_id=item.product_id,
            variant_id=item.variant_id,
            branch_id=stock_take.branch_id,
            warehouse_id=stock_take.warehouse_id,
            user_id=current_user.id,
            type=MovementType.ADJ,
            quantity=adjustment_qty,
            previous_stock=previous_stock,
            new_stock=new_stock,
            reason=f"Stock Take Adjustment (Take #{str(stock_take.id)[:8]})",
            reference_id=str(stock_take.id),
            company_id=current_user.company_id,
        )
        db.add(movement)

    # Mark as completed
    stock_take.status = StockTakeStatus.COMPLETED
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="El inventario cambió durante el conteo. Revisa la bodega.") from exc

    return await _get_stock_take_detail(db, stock_take_id, current_user.company_id)


@router.post("/{stock_take_id}/cancel", response_model=schemas.StockTake)
async def cancel_stock_take(
    stock_take_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """Cancel a stock take without applying changes."""
    result = await db.execute(
        select(StockTake).where(StockTake.id == stock_take_id, StockTake.company_id == current_user.company_id).with_for_update()
    )
    stock_take = result.scalars().first()
    if not stock_take:
        raise HTTPException(status_code=404, detail="Stock take not found")
    if stock_take.status != StockTakeStatus.IN_PROGRESS:
        raise HTTPException(status_code=400, detail="Stock take is not in progress")

    stock_take.status = StockTakeStatus.CANCELLED
    await db.commit()

    return await _get_stock_take_detail(db, stock_take_id, current_user.company_id)


async def _get_stock_take_detail(db: AsyncSession, stock_take_id: UUID, company_id: UUID):
    """Helper to load a stock take with all relationships."""
    query = select(StockTake).options(
        selectinload(StockTake.branch),
        selectinload(StockTake.warehouse),
        selectinload(StockTake.items).selectinload(StockTakeItem.product).options(
            selectinload(Product.images),
            selectinload(Product.variants),
            selectinload(Product.brand),
            selectinload(Product.unit_of_measure),
            selectinload(Product.category)
        ),
        selectinload(StockTake.items).selectinload(StockTakeItem.variant)
    ).where(StockTake.id == stock_take_id, StockTake.company_id == company_id)

    result = await db.execute(query)
    return result.scalars().first()
