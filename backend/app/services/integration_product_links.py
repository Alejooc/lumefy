"""Resolve imported product and variant links within a tenant."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from sqlalchemy import func, select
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
    if sku:
        normalized_sku = str(sku).strip()
        return (await db.execute(
            select(Product).where(
                Product.company_id == source.company_id,
                func.lower(func.trim(Product.sku)) == normalized_sku.casefold(),
            ).limit(1)
        )).scalars().first()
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
    if sku:
        normalized_sku = str(sku).strip()
        return (await db.execute(
            select(ProductVariant).where(
                ProductVariant.company_id == source.company_id,
                func.lower(func.trim(ProductVariant.sku)) == normalized_sku.casefold(),
            ).limit(1)
        )).scalars().first()
    return None
