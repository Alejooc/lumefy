"""Validate one provider inventory row and apply its stock snapshot."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationSyncRun


async def sync_inventory_row(
    db: AsyncSession,
    source: IntegrationSource,
    run: IntegrationSyncRun,
    item: dict[str, Any],
    mapping: dict[str, Any],
    external_products: dict[str, Any],
    external_variants: dict[str, Any],
    *,
    normalize_row: Callable[..., Any],
    resolve_targets: Callable[..., Awaitable[tuple[Any, Any]]],
    linked_product: Callable[..., Awaitable[Any]],
    linked_variant: Callable[..., Awaitable[Any]],
    upsert_inventory: Callable[..., Awaitable[bool]],
    record_error: Callable[..., None],
) -> None:
    row = normalize_row(item, mapping)
    product, variant = await resolve_targets(
        db,
        source,
        external_id=row.external_id,
        sku=row.sku,
        variant_external_id=row.variant_external_id,
        variant_sku=row.variant_sku,
        external_products=external_products,
        external_variants=external_variants,
        linked_product=linked_product,
        linked_variant=linked_variant,
    )
    context = {"external_id": row.external_id, "sku": row.sku}
    if not product:
        run.items_failed += 1
        record_error(run, "product_not_found", **context, variant_sku=row.variant_sku)
        return
    if product.company_id != source.company_id:
        run.items_failed += 1
        record_error(run, "company_mismatch", **context)
        return
    if row.quantity is None:
        run.items_failed += 1
        record_error(run, "quantity_invalid", **context)
        return
    if not await upsert_inventory(product, variant, row.quantity):
        run.items_failed += 1
        record_error(run, "stock_below_reserved", **context, quantity=row.quantity)
