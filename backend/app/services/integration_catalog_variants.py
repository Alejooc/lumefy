"""Synchronize provider variants for one imported catalog product."""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationRecordLink, IntegrationSource, IntegrationSyncRun
from app.models.product import Product


async def sync_catalog_variants(
    db: AsyncSession,
    source: IntegrationSource,
    product: Product,
    item: dict[str, Any],
    mapping: dict[str, Any],
    *,
    variants_path: str,
    variants_prefix: str,
    product_external_id: str,
    run: IntegrationSyncRun,
    product_external_price: float | None,
    product_external_cost: float | None,
    attribute_selection: dict[str, Any],
    detected_attribute_keys: dict[str, Any],
    pending_attribute_cleanup: dict[str, Any],
    as_list: Callable[[Any], list[Any]],
    value: Callable[..., Any],
    mapped_context: Callable[..., Any],
    as_float: Callable[[Any], float | None],
    record_error: Callable[..., None],
    find_or_create: Callable[..., Awaitable[tuple[Any, Any, bool]]],
    find_link: Callable[..., Awaitable[Any]],
    upsert_price_snapshot: Callable[..., Awaitable[None]],
    seed_prices: Callable[..., None],
    apply_fields: Callable[..., dict[str, Any]],
    collect_variant_attributes: Callable[..., dict[str, Any]],
    merge_imported_attributes: Callable[..., tuple[dict[str, Any], dict[str, Any]]],
) -> tuple[list[Any], dict[str, Any], list[dict[str, Any]]]:
    variant_items = as_list(value(item, variants_path))
    external_variants: dict[str, Any] = {}
    embedded_inventory: list[dict[str, Any]] = []

    for variant_item in variant_items:
        if not isinstance(variant_item, dict):
            continue
        external_id = str(mapped_context(
            variant_item, mapping, "variant.external_id", variants_prefix,
            "variant_id", "external_id", "id", "uuid",
        ) or "").strip()
        if not external_id:
            run.items_failed += 1
            record_error(
                run,
                "variant_missing_identity",
                product_external_id=product_external_id,
                variant_sku=mapped_context(
                    variant_item, mapping, "variant.sku", variants_prefix, "sku", "code", "reference"
                ),
            )
            continue

        sku_value = mapped_context(variant_item, mapping, "variant.sku", variants_prefix, "sku", "code", "reference")
        sku = str(sku_value).strip() if sku_value not in (None, "") else None
        name = str(mapped_context(
            variant_item, mapping, "variant.name", variants_prefix,
            "name", "title", "medida", "size", "color",
        ) or f"Variante {external_id}").strip()
        variant, link, was_created = await find_or_create(
            db, source, product, external_id=external_id, sku=sku, name=name, find_link=find_link,
        )
        external_price = as_float(mapped_context(
            variant_item, mapping, "variant.price", variants_prefix, "price", "sale_price", "selling_price"
        ))
        external_cost = as_float(mapped_context(
            variant_item, mapping, "variant.cost", variants_prefix, "cost", "purchase_price"
        ))
        await db.flush()
        await upsert_price_snapshot(
            db,
            source,
            entity_type="variant",
            external_id=external_id,
            product=product,
            variant=variant,
            external_price=external_price,
            external_cost=external_cost,
        )
        seed_prices(
            variant,
            product,
            external_price=external_price,
            external_cost=external_cost,
            variant_was_created=was_created,
            product_external_price=product_external_price,
            product_external_cost=product_external_cost,
        )
        imported_attributes = apply_fields(
            variant,
            variant_item,
            mapping,
            variants_prefix,
            attribute_selection=attribute_selection,
            detected_attribute_keys=detected_attribute_keys,
            pending_attribute_cleanup=pending_attribute_cleanup,
            imported_attributes=(link.imported_attributes or {}) if link else {},
            mapped_context=mapped_context,
            collect_variant_attributes=collect_variant_attributes,
            merge_imported_attributes=merge_imported_attributes,
        )
        await db.flush()
        if not link:
            link = IntegrationRecordLink(
                id=uuid.uuid4(),
                company_id=source.company_id,
                source_id=source.id,
                entity_type="variant",
                external_id=external_id,
            )
            db.add(link)
        link.is_active = True
        link.local_product_id = product.id
        link.local_variant_id = variant.id
        link.external_sku = sku
        link.last_synced_at = datetime.utcnow()
        link.raw_payload = variant_item
        link.imported_attributes = imported_attributes
        external_variants[external_id] = variant
        if sku:
            external_variants[f"sku:{sku}"] = variant

        quantity = as_float(mapped_context(
            variant_item, mapping, "variant.stock", variants_prefix,
            "stock", "quantity", "available", "inventory",
        ))
        if quantity is not None:
            embedded_inventory.append({
                "product": product,
                "variant": variant,
                "external_id": external_id,
                "sku": sku,
                "quantity": quantity,
                "raw": variant_item,
            })

    return variant_items, external_variants, embedded_inventory
