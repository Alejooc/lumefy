"""Batch external inventory reads to the provider's SKU query limits."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationRecordLink
from app.models.product import Product
from app.models.product_variant import ProductVariant

ProgressCallback = Callable[..., Awaitable[None]]

async def inventory_sku_values(
    db: AsyncSession,
    source: IntegrationSource,
    external_products: dict[str, Product] | None = None,
    external_variants: dict[str, ProductVariant] | None = None,
) -> list[str]:
    """Collect the external SKU values that the provider can resolve.

    A catalog/full sync already has the links in memory. For an inventory-only
    run, read the persisted integration links so the request remains bounded to
    products previously imported from this source.
    """

    values: set[str] = set()
    for lookup in (external_products or {}, external_variants or {}):
        for key in lookup:
            if key.startswith("sku:"):
                sku = key.removeprefix("sku:").strip()
                if sku:
                    values.add(sku)
    if values:
        return sorted(values)

    result = await db.execute(
        select(IntegrationRecordLink.external_sku, IntegrationRecordLink.raw_payload).where(
            IntegrationRecordLink.source_id == source.id,
            IntegrationRecordLink.entity_type.in_(["product", "variant"]),
        )
    )
    for external_sku, raw_payload in result.all():
        if external_sku not in (None, ""):
            values.add(str(external_sku).strip())
        if isinstance(raw_payload, dict):
            # Some providers expose the SKU under a product code (or under
            # ``thosku`` for a variant) while the catalog mapping was created
            # before that field was configured. Include those stable aliases
            # so an inventory-only run can still build its <=100 SKU batches.
            for key in ("sku", "product_sku", "thosku", "item_code", "code", "reference"):
                value = raw_payload.get(key)
                if value not in (None, "") and not isinstance(value, (dict, list)):
                    values.add(str(value).strip())
    return sorted(values)


async def fetch_inventory(
    db: AsyncSession,
    source: IntegrationSource,
    external_products: dict[str, Product] | None = None,
    external_variants: dict[str, ProductVariant] | None = None,
    progress_callback: ProgressCallback | None = None,
    *,
    endpoint_config: Callable[[IntegrationSource, str], dict[str, Any]],
    inventory_batch_config: Callable[[dict[str, Any]], dict[str, Any] | None],
    fetch_entity: Callable[..., Awaitable[list[dict[str, Any]]]],
    inventory_sku_values: Callable[..., Awaitable[list[str]]],
    report_progress: Callable[..., Awaitable[None]],
    url_for: Callable[[IntegrationSource, str | None], str],
    build_headers: Callable[[IntegrationSource], dict[str, str]],
    url_with_query: Callable[[str, dict[str, Any]], str],
    request_json: Callable[[str, dict[str, str]], Awaitable[tuple[int, Any]]],
    extract_entity_rows: Callable[[Any, dict[str, Any], str, int], list[dict[str, Any]]],
) -> list[dict[str, Any]]:
    """Fetch inventory, optionally splitting SKU values into provider-sized batches."""

    endpoint = endpoint_config(source, "inventory")
    batch = inventory_batch_config(endpoint)
    if not batch:
        return await fetch_entity(source, "inventory", progress_callback)

    path = endpoint.get("path")
    if not path:
        return []
    sku_values = await inventory_sku_values(db, source, external_products, external_variants)
    if not sku_values:
        await report_progress(
            progress_callback,
            stage="FETCHING",
            message="No hay SKU importados para consultar el inventario.",
            percent=40,
            current=0,
            total=0,
            entity="inventory",
            items_received=0,
            items_total=0,
        )
        return []

    url = url_for(source, str(path))
    headers = build_headers(source)
    batch_size = int(batch["size"])
    sku_batches = [sku_values[index : index + batch_size] for index in range(0, len(sku_values), batch_size)]
    all_items: list[dict[str, Any]] = []
    total_batches = len(sku_batches)
    for batch_index, sku_batch in enumerate(sku_batches, start=1):
        batch_url = url_with_query(url, {str(batch["query_param"]): ",".join(sku_batch)})
        status_code, payload = await request_json(batch_url, headers)
        rows = extract_entity_rows(payload, endpoint, "inventory", status_code)
        all_items.extend(rows)
        await report_progress(
            progress_callback,
            stage="FETCHING",
            message=f"Descargando inventario: lote {batch_index} de {total_batches} ({len(sku_batch)} SKU).",
            percent=10 + int(30 * batch_index / total_batches),
            current=batch_index,
            total=total_batches,
            entity="inventory",
            page=batch_index,
            pages_total=total_batches,
            items_received=len(all_items),
            items_total=len(sku_values),
        )

    return all_items
