"""Validate a checkout cart against the selected warehouse in bounded queries."""
from collections import defaultdict
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.branch import Branch
from app.models.inventory import Inventory
from app.models.product import Product
from app.models.warehouse import Warehouse
from app.schemas.storefront import PublicCheckoutPreviewItem


async def validate_checkout_inventory(
    db: AsyncSession, warehouse_id: UUID, rows: list[PublicCheckoutPreviewItem],
) -> None:
    if not rows:
        return
    product_ids = {row.product_id for row in rows}
    products = dict((await db.execute(
        select(Product.id, Product.track_inventory)
        .join(Branch, Branch.company_id == Product.company_id)
        .join(Warehouse, Warehouse.branch_id == Branch.id)
        .where(Warehouse.id == warehouse_id, Product.id.in_(product_ids))
    )).all())
    if product_ids - products.keys():
        raise HTTPException(status_code=400, detail="Uno o más productos no pertenecen a esta tienda")
    tracked = {product_id for product_id, track in products.items() if track}
    if not tracked:
        return

    stocks = (await db.execute(
        select(Inventory.product_id, Inventory.variant_id, Inventory.quantity, Inventory.reserved_quantity)
        .join(Branch, Branch.id == Inventory.branch_id)
        .join(Warehouse, and_(Warehouse.id == Inventory.warehouse_id, Warehouse.branch_id == Branch.id))
        .join(Product, and_(Product.id == Inventory.product_id, Product.company_id == Branch.company_id))
        .where(Warehouse.id == warehouse_id, Inventory.company_id == Branch.company_id,
               Inventory.product_id.in_(tracked))
    )).all()
    available: dict[tuple[UUID, UUID | None], float] = defaultdict(float)
    for product_id, variant_id, quantity, reserved in stocks:
        available[product_id, variant_id] += float(quantity or 0) - float(reserved or 0)

    requested: dict[tuple[UUID, UUID | None], float] = defaultdict(float)
    for row in rows:
        if row.product_id not in tracked:
            continue
        key = row.product_id, row.variant_id
        requested[key] += row.quantity
        if available[key] < requested[key]:
            raise HTTPException(
                status_code=400,
                detail=f"Stock insuficiente para '{row.title}'. Disponible: {max(0, available[key]):g}",
            )
