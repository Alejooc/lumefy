"""Persist provider price snapshots independently of internal product prices."""
import uuid
from datetime import datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationProductPrice, IntegrationSource
from app.models.product import Product
from app.models.product_variant import ProductVariant


async def upsert_external_price_snapshot(
    db: AsyncSession,
    source: IntegrationSource,
    *,
    entity_type: str,
    external_id: str,
    product: Product,
    variant: ProductVariant | None,
    external_price: float | None,
    external_cost: float | None,
) -> None:
    """Persist provider values without touching the internal sale price."""
    if external_price is None and external_cost is None:
        return
    snapshot = await db.scalar(
        select(IntegrationProductPrice).where(
            IntegrationProductPrice.source_id == source.id,
            IntegrationProductPrice.entity_type == entity_type,
            IntegrationProductPrice.external_id == external_id,
        )
    )
    if snapshot is None:
        snapshot = IntegrationProductPrice(
            id=uuid.uuid4(),
            company_id=source.company_id,
            source_id=source.id,
            entity_type=entity_type,
            external_id=external_id,
        )
        db.add(snapshot)
    snapshot.product_id = product.id
    snapshot.variant_id = variant.id if variant else None
    snapshot.external_price = external_price
    snapshot.external_cost = external_cost
    configured_currency = (source.configuration or {}).get("currency")
    snapshot.currency = str(configured_currency).strip().upper() if configured_currency else None
    snapshot.synced_at = datetime.utcnow()
