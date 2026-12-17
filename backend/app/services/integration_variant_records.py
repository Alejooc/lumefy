"""Find or create the local product variant for a provider row."""

from __future__ import annotations

import uuid
from typing import Any, Awaitable, Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationRecordLink
from app.models.product import Product
from app.models.product_variant import ProductVariant


async def find_or_create_variant(
    db: AsyncSession,
    source: IntegrationSource,
    product: Product,
    *,
    external_id: str,
    sku: str | None,
    name: str,
    find_link: Callable[..., Awaitable[IntegrationRecordLink | None]],
) -> tuple[ProductVariant, IntegrationRecordLink | None, bool]:
    link = await find_link(db, source.id, "variant", external_id)
    variant = await db.get(ProductVariant, link.local_variant_id) if link and link.local_variant_id else None
    if variant and variant.product_id != product.id:
        variant = None
    if not variant and sku:
        variant = (await db.execute(
            select(ProductVariant).where(
                ProductVariant.product_id == product.id,
                ProductVariant.sku == sku,
            ).limit(1)
        )).scalars().first()

    was_created = variant is None
    if not variant:
        variant = ProductVariant(
            id=uuid.uuid4(),
            company_id=source.company_id,
            product_id=product.id,
            name=name,
            sku=sku,
        )
        db.add(variant)
    else:
        variant.name = name
        if sku is not None:
            variant.sku = sku
    # A later catalog sync is the source-of-truth path that reactivates
    # archived variants protected by business history.
    variant.is_active = True
    return variant, link, was_created
