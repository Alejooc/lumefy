"""Persist a provider product link and update the current sync lookup cache."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationRecordLink, IntegrationSource
from app.models.product import Product


async def persist_catalog_product_link(
    db: AsyncSession,
    source: IntegrationSource,
    product: Product,
    item: dict[str, Any],
    *,
    external_id: str,
    sku: str | None,
    imported_attributes: dict[str, Any],
    link: IntegrationRecordLink | None,
    external_products: dict[str, Product],
) -> IntegrationRecordLink:
    if not link:
        link = IntegrationRecordLink(
            id=uuid.uuid4(),
            company_id=source.company_id,
            source_id=source.id,
            entity_type="product",
            external_id=external_id,
        )
        db.add(link)
    link.is_active = True
    link.local_product_id = product.id
    link.external_sku = sku
    link.last_synced_at = datetime.utcnow()
    link.raw_payload = item
    link.imported_attributes = imported_attributes
    external_products[external_id] = product
    if sku:
        external_products[f"sku:{sku}"] = product
    return link
