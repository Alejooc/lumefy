"""Synchronize one provider catalog product and its related records."""

from __future__ import annotations

from typing import Any, Awaitable, Callable
from copy import deepcopy
from uuid import uuid4

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationSyncRun
from app.models.product import Product
from app.services.outbox import enqueue_outbox_event


def catalog_event_snapshot(product):
    return deepcopy({key: getattr(product, key, None) for key in
        ("name", "sku", "barcode", "description", "brand_id", "category_id", "price",
         "cost", "is_active", "attributes", "image_url")})


async def sync_catalog_product(
    db: AsyncSession,
    source: IntegrationSource,
    run: IntegrationSyncRun,
    item: dict[str, Any],
    mapping: dict[str, Any],
    external_products: dict[str, Product],
    *,
    variants_path: str,
    variants_prefix: str,
    mapped: Callable[..., Any],
    as_float: Callable[[Any], float | None],
    record_error: Callable[..., None],
    find_or_create_product: Callable[..., Awaitable[tuple[Product, Any, bool]]],
    sync_product_values: Callable[..., Awaitable[tuple[str | None, float | None, float | None]]],
    apply_product_units: Callable[..., Awaitable[None]],
    prepare_product_attributes: Callable[..., tuple[dict[str, Any], set[str]]],
    apply_product_references: Callable[..., Awaitable[dict[str, Any]]],
    merge_imported_attributes: Callable[..., tuple[dict[str, Any], dict[str, Any]]],
    sync_product_images: Callable[..., Awaitable[None]],
    persist_product_link: Callable[..., Awaitable[Any]],
    sync_variants: Callable[..., Awaitable[tuple[list[Any], dict[str, Any], list[dict[str, Any]]]]],
    find_link: Callable[..., Awaitable[Any]],
) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    external_id = str(
        mapped(item, mapping, "product.external_id", "id", "external_id", "uuid", "product_id") or ""
    ).strip()
    name = str(mapped(item, mapping, "product.name", "name", "title", "product_name") or "").strip()
    if not external_id or not name:
        run.items_failed += 1
        record_error(
            run,
            "catalog_missing_identity",
            external_id=external_id,
            name=name,
            sku=mapped(item, mapping, "product.sku", "sku", "code", "reference"),
        )
        return {}, []

    sku_value = mapped(item, mapping, "product.sku", "sku", "code", "reference")
    sku = str(sku_value).strip() if sku_value not in (None, "") else None
    product, link, was_created = await find_or_create_product(
        db, source, external_id=external_id, name=name, sku=sku, find_link=find_link,
    )
    before = None if was_created else catalog_event_snapshot(product)
    if was_created:
        run.products_created += 1
    else:
        run.products_updated += 1

    primary_image_url, external_price, external_cost = await sync_product_values(
        db,
        source,
        product,
        item,
        mapping,
        external_id=external_id,
        name=name,
        sku=sku,
        was_created=was_created,
        flush=db.flush,
    )
    await apply_product_units(db, source, product, item, mapping)

    configuration = source.configuration or {}
    attribute_selection = configuration.get("attribute_selection") or {}
    detected_attribute_keys = configuration.get("attribute_keys") or {}
    pending_attribute_cleanup = configuration.get("pending_attribute_cleanup") or {}
    product_attributes, stale_attribute_keys = prepare_product_attributes(
        item,
        mapping,
        attribute_selection=attribute_selection,
        detected_attribute_keys=detected_attribute_keys,
        pending_attribute_cleanup=pending_attribute_cleanup,
    )
    product_attributes = await apply_product_references(
        db, source, product, item, mapping, product_attributes,
    )
    product.attributes, imported_attributes = merge_imported_attributes(
        product.attributes if isinstance(product.attributes, dict) else {},
        product_attributes,
        (link.imported_attributes or {}) if link else {},
        {str(key) for key in stale_attribute_keys},
    )

    await sync_product_images(db, source, product, item, mapping, primary_image_url=primary_image_url)
    # The record link has a foreign key to the product and must follow a flush.
    await db.flush()
    await persist_product_link(
        db,
        source,
        product,
        item,
        external_id=external_id,
        sku=sku,
        imported_attributes=imported_attributes,
        link=link,
        external_products=external_products,
    )

    variant_items, external_variants, embedded_inventory = await sync_variants(
        db,
        source,
        product,
        item,
        mapping,
        variants_path=variants_path,
        variants_prefix=variants_prefix,
        product_external_id=external_id,
        run=run,
        product_external_price=external_price,
        product_external_cost=external_cost,
        attribute_selection=attribute_selection,
        detected_attribute_keys=detected_attribute_keys,
        pending_attribute_cleanup=pending_attribute_cleanup,
    )
    if not variant_items:
        quantity = as_float(mapped(item, mapping, "product.stock", "stock", "quantity", "available"))
        if quantity is not None:
            embedded_inventory.append({
                "product": product,
                "variant": None,
                "external_id": external_id,
                "sku": sku,
                "quantity": quantity,
                "raw": item,
            })
    if was_created or before != catalog_event_snapshot(product):
        enqueue_outbox_event(db, event_type="product.changed", aggregate_type="product",
            aggregate_id=product.id, company_id=source.company_id,
            payload={"operation": "created" if was_created else "updated"},
            idempotency_key=f"product.changed:{uuid4()}")
    return external_variants, embedded_inventory
