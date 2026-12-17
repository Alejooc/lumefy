"""Find or create the tenant-local product for a provider catalog row."""

from __future__ import annotations

import uuid
from typing import Any, Awaitable, Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationRecordLink
from app.models.product import Product


async def find_or_create_product(
    db: AsyncSession,
    source: IntegrationSource,
    *,
    external_id: str,
    name: str,
    sku: str | None,
    find_link: Callable[..., Awaitable[IntegrationRecordLink | None]],
) -> tuple[Product, IntegrationRecordLink | None, bool]:
    link = await find_link(db, source.id, "product", external_id)
    product = await db.get(Product, link.local_product_id) if link and link.local_product_id else None
    if product and product.company_id != source.company_id:
        product = None
    if not product and sku:
        product = (await db.execute(
            select(Product).where(
                Product.company_id == source.company_id,
                Product.sku == sku,
            ).limit(1)
        )).scalars().first()

    was_created = product is None
    if was_created:
        product = Product(id=uuid.uuid4(), company_id=source.company_id, name=name, sku=sku)
        db.add(product)
    return product, link, was_created
