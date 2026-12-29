from typing import List
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import String, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from app.core.database import get_db
from app.core.permissions import PermissionChecker
from app.models.user import User
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.inventory import Inventory
from app.models.branch import Branch
from app.models.warehouse import Warehouse
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.manufacturing import BillOfMaterials, BillOfMaterialsLine, ManufacturingOrder, ManufacturingStatus
from app.schemas import manufacturing as schemas

router = APIRouter()

@router.get('/boms', response_model=List[schemas.BomOut])
async def list_boms(db: AsyncSession=Depends(get_db), current_user: User=Depends(PermissionChecker('manage_inventory'))):
    result = await db.execute(select(BillOfMaterials).options(selectinload(BillOfMaterials.lines)).where(BillOfMaterials.company_id==current_user.company_id, BillOfMaterials.is_active==True))
    return result.scalars().all()

@router.post('/boms', response_model=schemas.BomOut)
async def create_bom(data: schemas.BomIn, db: AsyncSession=Depends(get_db), current_user: User=Depends(PermissionChecker('manage_inventory'))):
    ids = {data.product_id, *(line.component_id for line in data.lines)}
    products = (await db.execute(select(Product.id).where(Product.id.in_(ids), Product.company_id==current_user.company_id))).scalars().all()
    if len(products) != len(ids) or not data.lines or any(line.component_id == data.product_id for line in data.lines):
        raise HTTPException(400, 'Producto o componente inválido')
    pairs = {(data.product_id, data.variant_id)} | {(line.component_id, line.variant_id) for line in data.lines}
    selected = {(product_id, variant_id) for product_id, variant_id in pairs if variant_id is not None}
    if selected:
        variants = (await db.execute(select(ProductVariant.product_id, ProductVariant.id)
            .join(Product, Product.id == ProductVariant.product_id)
            .where(
                ProductVariant.id.in_([variant_id for _, variant_id in selected]),
                Product.company_id == current_user.company_id,
                or_(ProductVariant.company_id == current_user.company_id, ProductVariant.company_id.is_(None))
            ))).all()
        if not selected.issubset(set(variants)):
            raise HTTPException(400, 'Variante inválida para el producto')
    bom = BillOfMaterials(product_id=data.product_id, variant_id=data.variant_id, quantity=data.quantity, company_id=current_user.company_id, created_by_id=current_user.id)
    db.add(bom); await db.flush()
    for line in data.lines: db.add(BillOfMaterialsLine(bom_id=bom.id, component_id=line.component_id, variant_id=line.variant_id, quantity=line.quantity, company_id=current_user.company_id))
    await db.commit(); await db.refresh(bom, attribute_names=['lines']); return bom

@router.get('/orders', response_model=List[schemas.ManufacturingOrderOut])
async def list_orders(db: AsyncSession=Depends(get_db), current_user: User=Depends(PermissionChecker('manage_inventory')),
                      search: str | None=Query(None, max_length=120), skip: int=Query(0, ge=0),
                      limit: int | None=Query(None, ge=1, le=500)):
    query = select(ManufacturingOrder).where(ManufacturingOrder.company_id == current_user.company_id)
    if search and search.strip():
        term = search.strip()
        matching_boms = select(BillOfMaterials.id).join(Product, Product.id == BillOfMaterials.product_id).where(
            BillOfMaterials.company_id == current_user.company_id, Product.company_id == current_user.company_id,
            or_(Product.name.icontains(term, autoescape=True), Product.sku.icontains(term, autoescape=True)))
        matching_branches = select(Branch.id).where(Branch.company_id == current_user.company_id, Branch.name.icontains(term, autoescape=True))
        query = query.where(or_(ManufacturingOrder.id.cast(String).icontains(term, autoescape=True),
            ManufacturingOrder.status.cast(String).icontains(term, autoescape=True),
            ManufacturingOrder.bom_id.in_(matching_boms), ManufacturingOrder.branch_id.in_(matching_branches)))
    query = query.order_by(ManufacturingOrder.created_at.desc(), ManufacturingOrder.id.desc()).offset(skip)
    if limit is not None:
        query = query.limit(limit)
    return (await db.execute(query)).scalars().all()

@router.post('/orders', response_model=schemas.ManufacturingOrderOut)
async def create_order(data: schemas.ManufacturingOrderIn, db: AsyncSession=Depends(get_db), current_user: User=Depends(PermissionChecker('manage_inventory'))):
    bom = await db.scalar(select(BillOfMaterials).where(BillOfMaterials.id==data.bom_id, BillOfMaterials.company_id==current_user.company_id))
    if not bom: raise HTTPException(404, 'Lista de materiales no encontrada')
    branch = await db.scalar(select(Branch.id).where(Branch.id == data.branch_id, Branch.company_id == current_user.company_id))
    if not branch: raise HTTPException(404, 'Sucursal no encontrada')
    if data.warehouse_id:
        warehouse = await db.scalar(select(Warehouse.id).where(
            Warehouse.id == data.warehouse_id, Warehouse.branch_id == data.branch_id,
            Warehouse.company_id == current_user.company_id, Warehouse.is_active.is_(True)))
        if not warehouse: raise HTTPException(404, 'Bodega no encontrada en la sucursal')
    order=ManufacturingOrder(**data.model_dump(), company_id=current_user.company_id, created_by_id=current_user.id); db.add(order); await db.commit(); await db.refresh(order); return order

async def _requirements(order: ManufacturingOrder) -> dict:
    factor = order.quantity / order.bom.quantity
    requirements = {}
    for line in order.bom.lines:
        key = (line.component_id, line.variant_id)
        requirements[key] = requirements.get(key, 0.0) + line.quantity * factor
    return requirements

async def _locked_order(db: AsyncSession, order_id: UUID, company_id: UUID):
    return await db.scalar(select(ManufacturingOrder)
        .options(selectinload(ManufacturingOrder.bom).selectinload(BillOfMaterials.lines))
        .where(ManufacturingOrder.id == order_id, ManufacturingOrder.company_id == company_id)
        .with_for_update())

async def _locked_inventory(db: AsyncSession, product_id: UUID, branch_id: UUID, company_id: UUID, warehouse_id: UUID | None = None, variant_id: UUID | None = None, create: bool = False):
    query = select(Inventory).where(
        Inventory.product_id == product_id, Inventory.branch_id == branch_id,
        Inventory.company_id == company_id, Inventory.variant_id == variant_id
    )
    if warehouse_id is not None:
        query = query.where(Inventory.warehouse_id == warehouse_id)
    rows = (await db.scalars(query.order_by(Inventory.id).with_for_update())).all()
    if len(rows) > 1:
        raise HTTPException(409, 'Selecciona una bodega para fabricar con stock en varias ubicaciones')
    if not rows and create:
        # Concurrent orders may create the same finished stock identity.
        await db.execute(insert(Inventory).values(
            product_id=product_id, branch_id=branch_id, company_id=company_id,
            warehouse_id=warehouse_id, variant_id=variant_id,
            quantity=0, reserved_quantity=0, average_cost=0
        ).on_conflict_do_nothing())
        rows = (await db.scalars(query.order_by(Inventory.id).with_for_update())).all()
        if len(rows) != 1:
            raise HTTPException(409, 'Selecciona una bodega para fabricar')
    return rows[0] if rows else None

@router.post('/orders/{order_id}/confirm', response_model=schemas.ManufacturingOrderOut)
async def confirm_order(order_id: UUID, db: AsyncSession=Depends(get_db), current_user: User=Depends(PermissionChecker('manage_inventory'))):
    order = await _locked_order(db, order_id, current_user.company_id)
    if not order or order.status != ManufacturingStatus.DRAFT: raise HTTPException(400, 'Orden no disponible para confirmar')
    requirements = await _requirements(order); inventories = {}
    for key, required in sorted(requirements.items(), key=lambda item: tuple(str(x or "") for x in item[0])):
        component_id, variant_id = key
        inventory = await _locked_inventory(db, component_id, order.branch_id, current_user.company_id, order.warehouse_id, variant_id)
        if not inventory or inventory.quantity - inventory.reserved_quantity < required: raise HTTPException(400, 'Stock insuficiente de componente')
        inventories[key] = inventory
    for key, required in requirements.items(): inventories[key].reserved_quantity += required
    order.status = ManufacturingStatus.CONFIRMED; await db.commit(); await db.refresh(order); return order

@router.post('/orders/{order_id}/complete', response_model=schemas.ManufacturingOrderOut)
async def complete_order(order_id: UUID, db: AsyncSession=Depends(get_db), current_user: User=Depends(PermissionChecker('manage_inventory'))):
    order = await _locked_order(db, order_id, current_user.company_id)
    if not order or order.status != ManufacturingStatus.CONFIRMED: raise HTTPException(400, 'Confirma la orden antes de completarla')
    production_cost = 0.0
    requirements = await _requirements(order)
    finished_key = (order.bom.product_id, order.bom.variant_id)
    keys = set(requirements) | {finished_key}
    stocks = {key: await _locked_inventory(db, key[0], order.branch_id, current_user.company_id, order.warehouse_id, key[1], create=key == finished_key)
              for key in sorted(keys, key=lambda key: tuple(str(x or "") for x in key))}
    for key, need in requirements.items():
        component_id, variant_id = key
        inv = stocks[key]
        if not inv or inv.quantity < need or inv.reserved_quantity < need: raise HTTPException(400, 'La reserva de componentes no está disponible')
        previous=inv.quantity; inv.quantity-=need; inv.reserved_quantity-=need; production_cost += need * inv.average_cost
        db.add(InventoryMovement(product_id=component_id, variant_id=variant_id, branch_id=order.branch_id, warehouse_id=inv.warehouse_id, user_id=current_user.id, type=MovementType.OUT, quantity=-need, previous_stock=previous, new_stock=inv.quantity, reference_id=str(order.id), reason='Manufacturing consumption', unit_cost=inv.average_cost, company_id=current_user.company_id))
    finished = stocks[finished_key]
    previous=finished.quantity; unit_cost=production_cost/order.quantity; finished.quantity+=order.quantity
    finished.average_cost=((previous*finished.average_cost)+(order.quantity*unit_cost))/finished.quantity
    db.add(InventoryMovement(product_id=order.bom.product_id, variant_id=order.bom.variant_id, branch_id=order.branch_id, warehouse_id=finished.warehouse_id, user_id=current_user.id, type=MovementType.IN, quantity=order.quantity, previous_stock=previous, new_stock=finished.quantity, reference_id=str(order.id), reason='Manufacturing finished', unit_cost=unit_cost, company_id=current_user.company_id))
    order.status=ManufacturingStatus.DONE; await db.commit(); await db.refresh(order); return order

@router.post('/orders/{order_id}/cancel', response_model=schemas.ManufacturingOrderOut)
async def cancel_order(order_id: UUID, db: AsyncSession=Depends(get_db), current_user: User=Depends(PermissionChecker('manage_inventory'))):
    order = await _locked_order(db, order_id, current_user.company_id)
    if not order or order.status not in {ManufacturingStatus.DRAFT, ManufacturingStatus.CONFIRMED}: raise HTTPException(400, 'Orden no disponible para cancelar')
    if order.status == ManufacturingStatus.CONFIRMED:
        for key, need in sorted((await _requirements(order)).items(), key=lambda item: tuple(str(x or "") for x in item[0])):
            component_id, variant_id = key
            inv=await _locked_inventory(db, component_id, order.branch_id, current_user.company_id, order.warehouse_id, variant_id)
            if not inv or inv.reserved_quantity < need: raise HTTPException(400, 'La reserva no puede liberarse')
            inv.reserved_quantity -= need
    order.status=ManufacturingStatus.CANCELLED; await db.commit(); await db.refresh(order); return order
