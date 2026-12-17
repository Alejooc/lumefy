"""Apply imported product fields and persist the provider price snapshot."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource
from app.models.product import Product


async def sync_catalog_product_values(
    db: AsyncSession,
    source: IntegrationSource,
    product: Product,
    item: dict[str, Any],
    mapping: dict[str, Any],
    *,
    external_id: str,
    name: str,
    sku: str | None,
    was_created: bool,
    mapped: Callable[..., Any],
    as_float: Callable[[Any], float | None],
    as_bool: Callable[[Any], bool | None],
    as_choice: Callable[[Any, set[str]], str | None],
    apply_fields: Callable[..., str | None],
    asset_url: Callable[..., str | None],
    flush: Callable[[], Awaitable[Any]],
    upsert_price_snapshot: Callable[..., Awaitable[None]],
    seed_prices: Callable[..., None],
) -> tuple[str | None, float | None, float | None]:
    product.name = name
    # A later catalog sync is the explicit path for restoring an archived product.
    product.is_active = True
    # Imported products remain sellable and purchasable unless the provider overrides them.
    product.sale_ok = True
    product.purchase_ok = True
    if sku is not None:
        product.sku = sku
    primary_image_url = apply_fields(
        product,
        source,
        item,
        mapping,
        mapped=mapped,
        as_float=as_float,
        as_bool=as_bool,
        as_choice=as_choice,
        asset_url=asset_url,
    )
    external_price = as_float(mapped(item, mapping, "product.price", "price", "sale_price", "selling_price"))
    external_cost = as_float(mapped(item, mapping, "product.cost", "cost", "purchase_price"))
    await flush()
    await upsert_price_snapshot(
        db,
        source,
        entity_type="product",
        external_id=external_id,
        product=product,
        variant=None,
        external_price=external_price,
        external_cost=external_cost,
    )
    seed_prices(
        product,
        external_price=external_price,
        external_cost=external_cost,
        was_created=was_created,
    )
    return primary_image_url, external_price, external_cost
