"""Explicit product homologation for a provider connection."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationRecordLink, IntegrationSource
from app.models.product import Product


class CatalogHomologationError(ValueError):
    pass


async def homologate_external_product(
    db: AsyncSession,
    source: IntegrationSource,
    *,
    external_id: str,
    external_sku: str | None,
    local_product_id: Any,
) -> IntegrationRecordLink:
    normalized_external_id = external_id.strip()
    if not normalized_external_id:
        raise CatalogHomologationError("El ID externo es obligatorio.")
    product = await db.scalar(
        select(Product).where(
            Product.id == local_product_id,
            Product.company_id == source.company_id,
        )
    )
    if not product:
        raise CatalogHomologationError("El producto local no existe en esta empresa.")

    link = await db.scalar(
        select(IntegrationRecordLink).where(
            IntegrationRecordLink.source_id == source.id,
            IntegrationRecordLink.entity_type == "product",
            IntegrationRecordLink.external_id == normalized_external_id,
        ).with_for_update()
    )
    if link is None:
        link = IntegrationRecordLink(
            company_id=source.company_id,
            source_id=source.id,
            entity_type="product",
            external_id=normalized_external_id,
            raw_payload={},
            imported_attributes={},
        )
        db.add(link)
    link.local_product_id = product.id
    link.external_sku = external_sku.strip() if external_sku else None
    await db.flush()
    return link
