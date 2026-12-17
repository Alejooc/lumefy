"""Repair legacy external product image references."""

from __future__ import annotations

from typing import Any, Awaitable, Callable
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationRecordLink
from app.models.product import Product
from app.models.product_image import ProductImage

async def repair_external_integration_images(
    db: AsyncSession,
    *,
    source_id: uuid.UUID | None = None,
    dry_run: bool = False,
    asset_url_matches_source: Callable[[IntegrationSource, str], bool],
    is_local_image_url: Callable[[str | None], bool],
    is_remote_image_url: Callable[[str | None], bool],
    cache_asset: Callable[[IntegrationSource, str], Awaitable[str | None]],
) -> dict[str, int]:
    """Move legacy integration image references back into local storage.

    Only products linked to an integration source are considered. Remote
    references that cannot be downloaded are removed from the visible product
    fields instead of being kept as a browser fallback.
    """

    query = (
        select(IntegrationRecordLink, IntegrationSource, Product)
        .join(IntegrationSource, IntegrationSource.id == IntegrationRecordLink.source_id)
        .join(Product, Product.id == IntegrationRecordLink.local_product_id)
        .where(
            IntegrationRecordLink.entity_type == "product",
            IntegrationRecordLink.local_product_id.is_not(None),
            Product.company_id == IntegrationSource.company_id,
            Product.is_active.is_(True),
        )
    )
    if source_id:
        query = query.where(IntegrationSource.id == source_id)

    linked_rows = (await db.execute(query)).all()
    products: dict[uuid.UUID, tuple[Product, list[IntegrationSource]]] = {}
    for _link, source, product in linked_rows:
        current = products.setdefault(product.id, (product, []))
        if all(existing.id != source.id for existing in current[1]):
            current[1].append(source)

    stats = {
        "products_scanned": 0,
        "products_changed": 0,
        "assets_repaired": 0,
        "assets_removed": 0,
        "assets_pending": 0,
    }

    for product, sources in products.values():
        stats["products_scanned"] += 1
        image_result = await db.execute(
            select(ProductImage)
            .where(ProductImage.product_id == product.id)
            .order_by(ProductImage.order, ProductImage.id)
        )
        image_rows = image_result.scalars().all()
        changed = False
        cache_results: dict[tuple[uuid.UUID, str], str | None] = {}
        known_local_urls = {
            str(row.image_url).strip()
            for row in image_rows
            if is_local_image_url(row.image_url)
        }
        if is_local_image_url(product.image_url):
            known_local_urls.add(str(product.image_url).strip())

        def matching_source(value: str) -> IntegrationSource | None:
            for candidate in sources:
                if asset_url_matches_source(candidate, value):
                    return candidate
            return None

        async def cache_legacy_url(value: str) -> str | None:
            source = matching_source(value)
            if source is None:
                return None
            key = (source.id, value)
            if key not in cache_results:
                cache_results[key] = None if dry_run else await cache_asset(source, value)
            return cache_results[key]

        local_rows: list[ProductImage] = []
        for row in image_rows:
            current_url = str(row.image_url or "").strip()
            if is_local_image_url(current_url):
                local_rows.append(row)
                continue
            if not is_remote_image_url(current_url):
                continue

            cached_url = await cache_legacy_url(current_url)
            if cached_url and is_local_image_url(cached_url):
                if not dry_run:
                    row.image_url = cached_url
                    changed = True
                local_rows.append(row)
                known_local_urls.add(cached_url)
                stats["assets_repaired"] += 1
                continue

            stats["assets_pending"] += 1
            if not dry_run:
                await db.delete(row)
                stats["assets_removed"] += 1
                changed = True

        current_primary = str(product.image_url or "").strip()
        if is_remote_image_url(current_primary):
            cached_primary = await cache_legacy_url(current_primary)
            if cached_primary and is_local_image_url(cached_primary):
                if not dry_run:
                    product.image_url = cached_primary
                    changed = True
                known_local_urls.add(cached_primary)
                stats["assets_repaired"] += 1
            else:
                stats["assets_pending"] += 1
                if not dry_run:
                    product.image_url = None
                    stats["assets_removed"] += 1
                    changed = True

        # Earlier repair executions may have removed the visible external
        # fields after a failed download. The original provider URLs remain in
        # this internal retry list, so use it to rebuild the local gallery once
        # the provider grants access again.
        attributes = product.attributes if isinstance(product.attributes, dict) else {}
        raw_legacy_urls = attributes.get("external_image_urls") or []
        legacy_urls: list[str] = []
        seen_legacy_urls: set[str] = set()
        if isinstance(raw_legacy_urls, list):
            for value in raw_legacy_urls:
                normalized_url = str(value or "").strip()
                url_key = normalized_url.casefold()
                if (
                    normalized_url
                    and url_key not in seen_legacy_urls
                    and is_remote_image_url(normalized_url)
                ):
                    seen_legacy_urls.add(url_key)
                    legacy_urls.append(normalized_url)

        used_orders = {
            int(row.order or 0)
            for row in local_rows
            if getattr(row, "order", None) is not None
        }
        for index, legacy_url in enumerate(legacy_urls):
            cached_url = await cache_legacy_url(legacy_url)
            if not cached_url or not is_local_image_url(cached_url):
                stats["assets_pending"] += 1
                continue
            if cached_url in known_local_urls:
                continue
            if dry_run:
                stats["assets_pending"] += 1
                continue

            order = index
            while order in used_orders:
                order += 1
            restored = ProductImage(
                id=uuid.uuid4(),
                product_id=product.id,
                image_url=cached_url,
                order=order,
            )
            db.add(restored)
            local_rows.append(restored)
            known_local_urls.add(cached_url)
            used_orders.add(order)
            if not is_local_image_url(product.image_url):
                product.image_url = cached_url
            stats["assets_repaired"] += 1
            changed = True

        if not dry_run and not is_local_image_url(product.image_url):
            first_local = next(
                (row.image_url for row in local_rows if is_local_image_url(row.image_url)),
                None,
            )
            if product.image_url != first_local:
                product.image_url = first_local
                changed = True

        if changed:
            stats["products_changed"] += 1

    return stats
