from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.inventory import Inventory


async def lock_sale_inventory(
    db: AsyncSession,
    *,
    company_id: UUID,
    branch_id: UUID,
    warehouse_id: UUID | None,
    product_id: UUID,
    variant_id: UUID | None,
) -> Inventory | None:
    """Lock the exact tenant, branch, warehouse and variant stock row for a sale."""
    result = await db.execute(
        select(Inventory)
        .where(
            Inventory.company_id == company_id,
            Inventory.branch_id == branch_id,
            Inventory.warehouse_id == warehouse_id if warehouse_id else Inventory.warehouse_id.is_(None),
            Inventory.product_id == product_id,
            Inventory.variant_id == variant_id if variant_id else Inventory.variant_id.is_(None),
        )
        .with_for_update()
    )
    return result.scalars().first()
