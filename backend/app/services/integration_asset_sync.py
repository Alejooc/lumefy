"""Synchronize product gallery rows to locally cached provider assets."""

from __future__ import annotations

import asyncio
import logging
from typing import Any, Awaitable, Callable
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource
from app.models.product import Product
from app.models.product_image import ProductImage

async def sync_product_images(
    db: AsyncSession,
    source: IntegrationSource,
    product: Product,
    item: dict[str, Any],
    mapping: dict[str, Any],
    *,
    primary_image_url: str | None = None,
    mapping_path: Callable[[dict[str, Any], str], str | None],
    as_list: Callable[[Any], list[Any]],
    value: Callable[[dict[str, Any], str | None], Any],
    asset_url: Callable[[IntegrationSource, Any], str | None],
    is_remote_image_url: Callable[[str | None], bool],
    is_local_image_url: Callable[[str | None], bool],
    image_download_concurrency: Callable[[IntegrationSource], int],
    cache_asset: Callable[[IntegrationSource, str], Awaitable[str | None]],
    logger: logging.Logger,
) -> None:
    path = mapping_path(mapping, "product.images")
    if not path:
        path = (source.configuration or {}).get("collections", {}).get("images_path")
    image_items = as_list(value(item, path)) if path else []

    if not path and not primary_image_url:
        # Sources without an image mapping have nothing to cache. Avoid an
        # unnecessary ProductImage query for every product, while still
        # preventing a legacy remote primary from remaining visible.
        if is_remote_image_url(product.image_url):
            product.image_url = None
        return

    existing_rows = (
        await db.execute(
            select(ProductImage)
            .where(ProductImage.product_id == product.id)
            .order_by(ProductImage.order, ProductImage.id)
        )
    ).scalars().all()

    # The provider response is authoritative when it contains an image list.
    # Older versions only appended missing rows, so a URL-base correction or a
    # changed provider payload left stale/broken images attached forever. Build
    # the provider snapshot first, then replace each URL with its local VPS
    # copy before reconciling rows below.
    provider_incoming: list[tuple[int, int, str]] = []
    seen_urls: set[str] = set()

    def add_provider_image(value: Any, order: int, index: int) -> None:
        if value in (None, ""):
            return
        normalized_url = str(value).strip()
        url_key = normalized_url.casefold()
        if not normalized_url or url_key in seen_urls:
            return
        seen_urls.add(url_key)
        provider_incoming.append((order, index, normalized_url))

    # Some providers expose only a primary image field and do not expose a
    # gallery. It must go through the same local-cache path as gallery images.
    if primary_image_url:
        add_provider_image(primary_image_url, 0, -1)

    for index, image in enumerate(image_items):
        if isinstance(image, str):
            image_url = asset_url(source, image)
            order = index
        elif isinstance(image, dict):
            image_url = asset_url(
                source,
                image.get("url")
                or image.get("image_url")
                or image.get("src")
                or image.get("image")
                or image.get("path"),
            )
            try:
                raw_order = image.get("order")
                if raw_order in (None, ""):
                    raw_order = image.get("position")
                order = int(raw_order) if raw_order not in (None, "") else index
            except (TypeError, ValueError):
                order = index
        else:
            continue
        if not image_url:
            continue
        add_provider_image(image_url, order, index)

    provider_incoming.sort(key=lambda value: (value[0], value[1]))

    if not provider_incoming:
        # A sync must never leave a remote image reference visible. Preserve
        # local assets, but remove old provider URLs when the provider sends no
        # usable image data in this run.
        for row in existing_rows:
            if is_remote_image_url(row.image_url):
                await db.delete(row)
        if not is_local_image_url(product.image_url):
            previous_local = next(
                (row.image_url for row in existing_rows if is_local_image_url(row.image_url)),
                None,
            )
            product.image_url = previous_local
        return

    # Download the gallery concurrently, but with a per-source cap. The
    # provider URL is hashed by _cache_provider_asset, so retries and repeated
    # catalog runs remain idempotent and never create duplicate files.
    semaphore = asyncio.Semaphore(image_download_concurrency(source))

    async def cache_image(provider_url: str) -> str | None:
        if is_local_image_url(provider_url):
            return provider_url
        async with semaphore:
            try:
                return await cache_asset(source, provider_url)
            except Exception as exc:  # noqa: BLE001 - one bad image must not stop the catalog
                logger.warning("No se pudo procesar la imagen externa %s: %s", provider_url, exc)
                return None

    unique_urls = list(dict.fromkeys(provider_url for _order, _index, provider_url in provider_incoming))
    cached_results = await asyncio.gather(*(cache_image(url) for url in unique_urls))
    cached_by_provider = dict(zip(unique_urls, cached_results, strict=False))

    incoming: list[tuple[int, int, str]] = []
    for order, index, provider_url in provider_incoming:
        cached_url = cached_by_provider.get(provider_url)
        local_url = cached_url if is_local_image_url(cached_url) else None
        if not local_url:
            # Keep a previous local copy at the same position when the
            # provider is temporarily unavailable. Never persist the provider
            # URL as a fallback: the next sync will retry the download.
            fallback = next(
                (
                    row
                    for row in existing_rows
                    if (row.order or 0) == order and is_local_image_url(row.image_url)
                ),
                None,
            )
            local_url = fallback.image_url if fallback else None
        if local_url:
            incoming.append((order, index, local_url))

    # Keep the provider references for traceability and for future refreshes.
    # Successful downloads point product.image_url/ProductImage.image_url to a
    # local file. These references are not exposed by the storefront.
    product.attributes = {
        **(getattr(product, "attributes", None) or {}),
        "external_image_urls": [
            provider_url
            for _order, _index, provider_url in provider_incoming
            if is_remote_image_url(provider_url)
        ],
    }
    if not incoming:
        # _sync_products maps the provider's primary image before entering
        # this function. If every new download failed, restore the previous
        # local primary instead of leaving an external URL in the storefront.
        previous_local = next(
            (row.image_url for row in existing_rows if is_local_image_url(row.image_url)),
            None,
        )
        if previous_local:
            product.image_url = previous_local
        elif not is_local_image_url(product.image_url):
            product.image_url = None

        for row in existing_rows:
            if is_remote_image_url(row.image_url):
                await db.delete(row)
        return

    existing_by_url = {
        str(row.image_url).strip().casefold(): row
        for row in existing_rows
        if row.image_url and str(row.image_url).strip()
    }
    used_ids: set[Any] = set()

    for order, _index, image_url in incoming:
        url_key = image_url.casefold()
        existing = existing_by_url.get(url_key)
        if existing is not None and existing.id in used_ids:
            existing = None

        # Reuse a row at the same position when the provider changed the URL.
        # This keeps the table small and fixes stale URLs without recreating
        # every row on every catalog run.
        if existing is None:
            existing = next(
                (
                    row
                    for row in existing_rows
                    if row.id not in used_ids and (row.order or 0) == order
                ),
                None,
            )

        if existing is None:
            existing = ProductImage(
                id=uuid.uuid4(),
                product_id=product.id,
                image_url=image_url,
                order=order,
            )
            db.add(existing)
        else:
            existing.image_url = image_url
            existing.order = order
        used_ids.add(existing.id)

    # Remove rows that no longer exist in the provider response.  This is what
    # clears old malformed bases and duplicate entries after the next sync.
    for row in existing_rows:
        if row.id not in used_ids:
            await db.delete(row)

    product.image_url = incoming[0][2]
