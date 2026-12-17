"""Project embedded provider stock into inventory sync rows."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationSyncRun
from app.models.product import Product
from app.models.product_variant import ProductVariant

ProgressCallback = Callable[[dict[str, Any]], Awaitable[None]]

async def load_embedded_inventory(
    db: AsyncSession,
    source: IntegrationSource,
    run: IntegrationSyncRun,
    progress_callback: ProgressCallback | None = None,
    *,
    fetch_entity: Callable[..., Awaitable[list[dict[str, Any]]]],
    field_map: Callable[[IntegrationSource], dict[str, Any]],
    mapped: Callable[..., Any],
    mapped_context: Callable[..., Any],
    as_list: Callable[[Any], list[Any]],
    value: Callable[[Any, str | None], Any],
    as_float: Callable[[Any], float | None],
    linked_product: Callable[..., Awaitable[Product | None]],
    linked_variant: Callable[..., Awaitable[ProductVariant | None]],
) -> list[dict[str, Any]]:
    """Read stock embedded in the catalog without modifying catalog records."""
    items = await fetch_entity(source, "products", progress_callback)
    mapping = field_map(source)
    collections = (source.configuration or {}).get("collections") or {}
    variants_path = collections.get("variants_path") or "variants[]"
    variants_prefix = str(variants_path)
    if not variants_prefix.endswith("[]"):
        variants_prefix = f"{variants_prefix}[]"
    embedded_inventory: list[dict[str, Any]] = []

    for item in items:
        external_id_value = mapped(
            item,
            mapping,
            "product.external_id",
            "id",
            "external_id",
            "uuid",
            "product_id",
        )
        external_id = str(external_id_value).strip() if external_id_value not in (None, "") else None
        sku_value = mapped(item, mapping, "product.sku", "sku", "code", "reference")
        sku = str(sku_value).strip() if sku_value not in (None, "") else None
        product = await linked_product(db, source, external_id, sku)
        variant_items = as_list(value(item, variants_path))

        if variant_items:
            for variant_item in variant_items:
                if not isinstance(variant_item, dict):
                    continue
                quantity = as_float(mapped_context(
                    variant_item,
                    mapping,
                    "variant.stock",
                    variants_prefix,
                    "stock",
                    "quantity",
                    "available",
                    "inventory",
                ))
                if quantity is None:
                    continue
                variant_external_value = mapped_context(
                    variant_item,
                    mapping,
                    "variant.external_id",
                    variants_prefix,
                    "variant_id",
                    "external_id",
                    "id",
                    "uuid",
                )
                variant_external_id = (
                    str(variant_external_value).strip() if variant_external_value not in (None, "") else None
                )
                variant_sku_value = mapped_context(
                    variant_item,
                    mapping,
                    "variant.sku",
                    variants_prefix,
                    "sku",
                    "code",
                    "reference",
                )
                variant_sku = str(variant_sku_value).strip() if variant_sku_value not in (None, "") else None
                variant = await linked_variant(db, source, variant_external_id, variant_sku)
                if not variant:
                    run.items_failed += 1
                    continue
                variant_product = await db.get(Product, variant.product_id)
                if not variant_product or variant_product.company_id != source.company_id:
                    run.items_failed += 1
                    continue
                embedded_inventory.append(
                    {
                        "product": variant_product,
                        "variant": variant,
                        "quantity": quantity,
                    }
                )
            continue

        quantity = as_float(mapped(item, mapping, "product.stock", "stock", "quantity", "available"))
        if quantity is None:
            continue
        if not product:
            run.items_failed += 1
            continue
        embedded_inventory.append({"product": product, "variant": None, "quantity": quantity})

    return embedded_inventory
