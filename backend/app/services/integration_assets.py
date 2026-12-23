"""Store and prune provider images in the shared local asset volume."""

from __future__ import annotations

import asyncio
from io import BytesIO
import logging
import os
from pathlib import Path
import re
import tempfile
from typing import Any, Awaitable, Callable
import uuid
from urllib import parse as urlparse

from PIL import Image, UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource
from app.models.product import Product
from app.models.product_image import ProductImage
from app.services.image_upload import IMAGE_EXTENSIONS
from app.services.integration_errors import IntegrationRequestError

LOGGER = logging.getLogger("lumefy.integration")
MAX_PROXY_ASSET_BYTES = 10 * 1024 * 1024
LOCAL_INTEGRATION_ASSET_PREFIX = "/static/uploads/integrations"
LOCAL_IMAGE_EXTENSIONS = {
    "image/jpeg": ".jpg",
    "image/jpg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


def provider_asset_url(source: IntegrationSource, value: object) -> str | None:
    """Resolve a provider image value against the configured asset base URL."""
    if value in (None, ""):
        return None
    url = str(value).strip()
    parsed_url = urlparse.urlsplit(url)
    if parsed_url.scheme in {"http", "https"} and parsed_url.netloc:
        return url
    configuration = source.configuration or {}
    base_url = str(configuration.get("asset_base_url") or source.base_url or "").strip()
    parsed_base = urlparse.urlsplit(base_url)
    if parsed_base.scheme in {"http", "https"} and parsed_base.netloc:
        base_path = parsed_base.path.rstrip("/")
        relative_path = parsed_url.path.lstrip("/")
        joined_path = f"{base_path}/{relative_path}" if base_path else f"/{relative_path}"
        return urlparse.urlunsplit(
            (parsed_base.scheme, parsed_base.netloc, joined_path, parsed_url.query, parsed_url.fragment)
        )
    return urlparse.urljoin(base_url.rstrip("/") + "/", url.lstrip("/"))


def asset_url_matches_source(
    source: IntegrationSource,
    url: str,
    *,
    validate_url_syntax: Callable[[str], Any],
    origin: Callable[[Any], tuple[str, str, int]],
) -> bool:
    """Check that an asset URL remains under this source's configured origin/path."""
    try:
        target = validate_url_syntax(url)
        configuration = source.configuration or {}
        base_value = str(configuration.get("asset_base_url") or source.base_url or "").strip()
        base = validate_url_syntax(base_value)
    except (IntegrationRequestError, TypeError, ValueError):
        return False

    if origin(target) != origin(base):
        return False
    base_path = base.path.rstrip("/")
    if not base_path or base_path == "/":
        return True
    target_path = target.path.rstrip("/") or "/"
    return target_path == base_path or target_path.startswith(f"{base_path}/")


def _integration_asset_directory() -> Path:
    configured_directory = os.getenv("INTEGRATION_ASSET_DIR")
    if configured_directory:
        return Path(configured_directory)
    # This resolves to /app/static/uploads/integrations in the production
    # worker and backend containers, which share the backend_static volume.
    return Path(__file__).resolve().parents[2] / "static" / "uploads" / "integrations"


def _local_asset_key(source: IntegrationSource, provider_url: str) -> str:
    import hashlib

    return hashlib.sha256(f"{source.id}:{provider_url}".encode("utf-8")).hexdigest()


def _local_asset_url(source: IntegrationSource, provider_url: str, extension: str) -> str:
    return f"{LOCAL_INTEGRATION_ASSET_PREFIX}/{source.id}/{_local_asset_key(source, provider_url)}{extension}"


def _local_asset_file_candidates(source: IntegrationSource, provider_url: str) -> list[tuple[str, Path]]:
    directory = _integration_asset_directory() / str(source.id)
    key = _local_asset_key(source, provider_url)
    return [
        (
            _local_asset_url(source, provider_url, extension),
            directory / f"{key}{extension}",
        )
        for extension in LOCAL_IMAGE_EXTENSIONS.values()
    ]


async def cache_provider_asset(
    source: IntegrationSource,
    provider_url: str,
    *,
    request_asset: Callable[[IntegrationSource, str], Awaitable[tuple[str, bytes]]],
) -> str | None:
    """Download one provider image to the shared VPS volume.

    The URL hash makes downloads idempotent. Existing local files are served
    without contacting the provider again. A failed refresh returns ``None``
    so the caller can retain the previous local image instead of replacing it
    with a broken URL.
    """

    normalized_url = (provider_url or "").strip()
    if not normalized_url:
        return None

    for local_url, target_path in _local_asset_file_candidates(source, normalized_url):
        if target_path.is_file() and target_path.stat().st_size > 0:
            return local_url

    try:
        content_type, body = await request_asset(source, normalized_url)
        extension = LOCAL_IMAGE_EXTENSIONS.get(content_type.lower())
        if not extension:
            raise IntegrationRequestError("Formato de imagen no permitido para almacenamiento local.", 415)
        try:
            with Image.open(BytesIO(body), formats=tuple(IMAGE_EXTENSIONS)) as image:
                image.verify()
        except (Image.DecompressionBombError, UnidentifiedImageError, OSError, SyntaxError, ValueError) as exc:
            raise IntegrationRequestError("El proveedor devolvió una imagen corrupta.", 422) from exc

        directory = _integration_asset_directory() / str(source.id)
        directory.mkdir(parents=True, exist_ok=True)
        target_path = directory / f"{_local_asset_key(source, normalized_url)}{extension}"
        if not target_path.is_file() or target_path.stat().st_size == 0:
            descriptor, temporary_path = tempfile.mkstemp(prefix=".asset-", dir=directory)
            try:
                with os.fdopen(descriptor, "wb") as output:
                    output.write(body)
                    output.flush()
                    os.fsync(output.fileno())
                os.replace(temporary_path, target_path)
            except Exception:
                if os.path.exists(temporary_path):
                    os.unlink(temporary_path)
                raise
        return _local_asset_url(source, normalized_url, extension)
    except (IntegrationRequestError, OSError) as exc:
        LOGGER.warning("No se pudo guardar la imagen externa %s: %s", normalized_url, exc)
        return None


def _image_download_concurrency(source: IntegrationSource) -> int:
    """Return a bounded image fan-out for one catalog sync.

    Image requests used to run strictly one after another, which made a
    catalog with several gallery images per product take many minutes. Keep a
    conservative default and let a source opt down/up without allowing an
    accidental provider overload.
    """

    configuration = getattr(source, "configuration", None) or {}
    raw_value = configuration.get("image_download_concurrency", 8)
    try:
        return min(16, max(1, int(raw_value)))
    except (TypeError, ValueError):
        return 8


def _is_local_integration_asset(value: str | None) -> bool:
    return bool(value and value.startswith(f"{LOCAL_INTEGRATION_ASSET_PREFIX}/"))


def _is_local_image_url(value: str | None) -> bool:
    """Return whether an image URL is served by Lumefy's own storage."""

    normalized = str(value or "").strip()
    return normalized.startswith("/static/") or normalized.startswith("static/")


def _is_remote_image_url(value: str | None) -> bool:
    """Return whether an image value would make the browser call a remote host."""

    normalized = str(value or "").strip()
    if not normalized:
        return False
    parsed = urlparse.urlsplit(normalized)
    return parsed.scheme in {"http", "https"} or bool(parsed.netloc)


_LOCAL_ASSET_FILENAME = re.compile(r"^[0-9a-f]{64}\.(?:jpg|png|webp|gif)$")


def _local_integration_asset_path(value: str | None) -> Path | None:
    """Resolve one generated local asset URL without allowing path traversal."""
    if not _is_local_integration_asset(value):
        return None

    relative = value[len(f"{LOCAL_INTEGRATION_ASSET_PREFIX}/") :]
    parts = relative.split("/")
    if len(parts) != 2 or not parts[0] or not _LOCAL_ASSET_FILENAME.fullmatch(parts[1]):
        return None
    try:
        uuid.UUID(parts[0])
    except ValueError:
        return None

    root = _integration_asset_directory().resolve()
    candidate = (root / parts[0] / parts[1]).resolve()
    if root not in candidate.parents:
        return None
    return candidate


async def remove_unreferenced_local_assets(
    db: AsyncSession,
    asset_urls: set[str],
) -> int:
    """Remove cached provider files no longer referenced by any product."""
    normalized_urls = {
        str(value).strip()
        for value in asset_urls
        if _local_integration_asset_path(value) is not None
    }
    if not normalized_urls:
        return 0

    product_refs = await db.execute(
        select(Product.image_url).where(Product.image_url.in_(normalized_urls))
    )
    image_refs = await db.execute(
        select(ProductImage.image_url).where(ProductImage.image_url.in_(normalized_urls))
    )
    referenced = {
        str(value).strip()
        for value in [*product_refs.scalars().all(), *image_refs.scalars().all()]
        if value
    }
    removable = normalized_urls - referenced
    if not removable:
        return 0

    def unlink_files() -> int:
        removed = 0
        for value in removable:
            path = _local_integration_asset_path(value)
            if path is None:
                continue
            try:
                path.unlink()
            except FileNotFoundError:
                continue
            except OSError:
                LOGGER.warning("No se pudo eliminar la imagen local %s", path)
                continue
            removed += 1
        return removed

    removed = await asyncio.to_thread(unlink_files)
    for value in removable:
        path = _local_integration_asset_path(value)
        if path is None:
            continue
        try:
            path.parent.rmdir()
        except OSError:
            pass
    return removed


async def prune_orphaned_local_assets(db: AsyncSession) -> int:
    """Remove old generated files that no longer have a database reference."""
    root = _integration_asset_directory()
    if not root.is_dir():
        return 0

    files = [path for path in root.glob("*/*") if path.is_file()]
    if not files:
        return 0

    product_refs = await db.execute(
        select(Product.image_url).where(Product.image_url.like(f"{LOCAL_INTEGRATION_ASSET_PREFIX}/%"))
    )
    image_refs = await db.execute(
        select(ProductImage.image_url).where(ProductImage.image_url.like(f"{LOCAL_INTEGRATION_ASSET_PREFIX}/%"))
    )
    referenced = {
        str(value).strip()
        for value in [*product_refs.scalars().all(), *image_refs.scalars().all()]
        if value
    }

    orphaned = []
    for path in files:
        try:
            relative = path.relative_to(root)
        except ValueError:
            continue
        if len(relative.parts) != 2:
            continue
        value = f"{LOCAL_INTEGRATION_ASSET_PREFIX}/{relative.parts[0]}/{relative.parts[1]}"
        if _local_integration_asset_path(value) is not None and value not in referenced:
            orphaned.append(path)

    def unlink_files() -> int:
        removed = 0
        for path in orphaned:
            try:
                path.unlink()
            except FileNotFoundError:
                continue
            except OSError:
                LOGGER.warning("No se pudo eliminar la imagen local huérfana %s", path)
                continue
            removed += 1
        return removed

    removed = await asyncio.to_thread(unlink_files)
    for path in {item.parent for item in orphaned}:
        try:
            path.rmdir()
        except OSError:
            pass
    return removed
