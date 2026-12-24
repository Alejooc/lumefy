"""Resolve imported product and variant links within a tenant."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationRecordLink
from app.models.product import Product
from app.models.product_variant import ProductVariant

async def find_link(
    db: AsyncSession, source_id: Any, entity_type: str, external_id: str
) -> IntegrationRecordLink | None:
    result = await db.execute(
        select(IntegrationRecordLink).where(
            IntegrationRecordLink.source_id == source_id,
            IntegrationRecordLink.entity_type == entity_type,
            IntegrationRecordLink.external_id == external_id,
        )
    )
    return result.scalars().first()


async def find_link_by_sku(
    db: AsyncSession, source_id: Any, entity_type: str, external_sku: str
) -> IntegrationRecordLink | None:
    result = await db.execute(
        select(IntegrationRecordLink)
        .where(
            IntegrationRecordLink.source_id == source_id,
            IntegrationRecordLink.entity_type == entity_type,
            IntegrationRecordLink.external_sku == external_sku,
        )
        .order_by(IntegrationRecordLink.updated_at.desc())
        .limit(1)
    )
    return result.scalars().first()


async def resolve_linked_product(
    db: AsyncSession,
    source: IntegrationSource,
    external_id: str | None,
    sku: str | None,
    *,
    find_link: Callable[..., Awaitable[IntegrationRecordLink | None]],
    find_link_by_sku: Callable[..., Awaitable[IntegrationRecordLink | None]],
) -> Product | None:
    link = await find_link(db, source.id, "product", external_id) if external_id else None
    if not link and sku:
        link = await find_link_by_sku(db, source.id, "product", sku)
    product = await db.get(Product, link.local_product_id) if link and link.local_product_id else None
    if product and product.company_id == source.company_id:
        return product
    # A matching tenant SKU is not sufficient homologation evidence. Only a
    # persisted source-scoped external-ID/SKU link may resolve an existing row.
    return None


async def resolve_linked_variant(
    db: AsyncSession,
    source: IntegrationSource,
    external_id: str | None,
    sku: str | None,
    *,
    find_link: Callable[..., Awaitable[IntegrationRecordLink | None]],
    find_link_by_sku: Callable[..., Awaitable[IntegrationRecordLink | None]],
) -> ProductVariant | None:
    link = await find_link(db, source.id, "variant", external_id) if external_id else None
    if not link and sku:
        link = await find_link_by_sku(db, source.id, "variant", sku)
    variant = await db.get(ProductVariant, link.local_variant_id) if link and link.local_variant_id else None
    if variant and variant.company_id == source.company_id:
        return variant
    # Keep variant identity source-scoped for the same reason as products.
    return None
