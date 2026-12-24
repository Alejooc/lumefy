from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.product import Product
from app.models.supplier_product_link import SupplierProductLink


async def sync_legacy_supplier_projection(
    db: AsyncSession,
    product: Product,
    company_id: UUID,
    *,
    user_id: UUID | None = None,
) -> None:
    """Mirror Product.supplier_id into the preferred general offer for old clients."""
    links_result = await db.execute(select(SupplierProductLink).where(
        SupplierProductLink.company_id == company_id,
        SupplierProductLink.product_id == product.id,
        SupplierProductLink.variant_id.is_(None),
    ))
    links = list(links_result.scalars().all())
    supplier_id = product.supplier_id

    if supplier_id is None:
        for link in links:
            link.is_preferred = False
        return

    link = next((item for item in links if item.supplier_id == supplier_id), None)
    if link is None:
        link = SupplierProductLink(
            company_id=company_id,
            supplier_id=supplier_id,
            product_id=product.id,
            is_preferred=True,
            is_active=True,
            source="manual",
            created_by_id=user_id,
            updated_by_id=user_id,
        )
        db.add(link)
    else:
        link.is_active = True
        link.is_preferred = True
        link.updated_by_id = user_id

    await db.execute(update(SupplierProductLink).where(
        SupplierProductLink.company_id == company_id,
        SupplierProductLink.product_id == product.id,
        SupplierProductLink.variant_id.is_(None),
        SupplierProductLink.supplier_id != supplier_id,
    ).values(is_preferred=False))
