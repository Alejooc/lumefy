from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import PermissionChecker
from app.models.branch import Branch
from app.models.inventory_location import InventoryLocation
from app.models.user import User
from app.models.warehouse import Warehouse
from app.schemas import inventory_location as schemas

router = APIRouter()


@router.get("/", response_model=list[schemas.LocationOut])
async def list_locations(
    branch_id: UUID | None = None,
    warehouse_id: UUID | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("view_inventory")),
):
    query = select(InventoryLocation).join(Branch).where(
        Branch.company_id == current_user.company_id,
        InventoryLocation.company_id == current_user.company_id,
        InventoryLocation.is_active.is_(True),
    )
    if branch_id:
        query = query.where(InventoryLocation.branch_id == branch_id)
    if warehouse_id:
        query = query.where(InventoryLocation.warehouse_id == warehouse_id)
    return (await db.execute(query.order_by(InventoryLocation.code))).scalars().all()


@router.post("/", response_model=schemas.LocationOut)
async def create_location(
    data: schemas.LocationIn,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
):
    branch = await db.scalar(select(Branch).where(
        Branch.id == data.branch_id, Branch.company_id == current_user.company_id
    ).with_for_update())
    if not branch:
        raise HTTPException(404, "Sucursal no encontrada")

    warehouse_query = select(Warehouse).where(
        Warehouse.branch_id == branch.id,
        Warehouse.company_id == current_user.company_id,
        Warehouse.is_active.is_(True),
    )
    if data.warehouse_id:
        warehouse_query = warehouse_query.where(Warehouse.id == data.warehouse_id)
    else:
        warehouse_query = warehouse_query.where(Warehouse.is_default.is_(True))
    warehouse = await db.scalar(warehouse_query)
    if not warehouse:
        if data.warehouse_id:
            raise HTTPException(404, "Bodega no encontrada en la sucursal")
        raise HTTPException(409, "La sucursal no tiene una bodega principal")

    existing = await db.scalar(select(InventoryLocation.id).where(
        InventoryLocation.branch_id == branch.id, InventoryLocation.code == data.code
    ))
    if existing:
        raise HTTPException(409, "El código de ubicación ya existe")

    item = InventoryLocation(
        **data.model_dump(exclude={"warehouse_id"}), warehouse_id=warehouse.id,
        company_id=current_user.company_id, created_by_id=current_user.id,
    )
    db.add(item)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if getattr(getattr(exc.orig, "__cause__", None), "constraint_name", None) == "uq_inventory_location_branch_code":
            raise HTTPException(409, "El código de ubicación ya existe") from exc
        raise
    await db.refresh(item)
    return item
