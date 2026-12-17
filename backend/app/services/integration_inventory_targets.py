"""Resolve provider inventory identifiers to already linked local records."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from app.models.product import Product


async def resolve_inventory_targets(
    db: Any,
    source: Any,
    *,
    external_id: str | None,
    sku: str | None,
    variant_external_id: str | None,
    variant_sku: str | None,
    external_products: dict[str, Any],
    external_variants: dict[str, Any],
    linked_product: Callable[..., Awaitable[Any]],
    linked_variant: Callable[..., Awaitable[Any]],
) -> tuple[Any | None, Any | None]:
    variant = (
        external_variants.get(variant_external_id or "")
        or (external_variants.get(f"sku:{variant_sku}") if variant_sku else None)
    )
    if not variant and (variant_external_id or variant_sku):
        variant = await linked_variant(db, source, variant_external_id, variant_sku)

    product = external_products.get(external_id or "") or (
        external_products.get(f"sku:{sku}") if sku else None
    )
    if variant:
        product = await db.get(Product, variant.product_id)
    if not product:
        product = await linked_product(db, source, external_id, sku)
    return product, variant
