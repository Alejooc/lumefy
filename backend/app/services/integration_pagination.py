from __future__ import annotations

from datetime import datetime, timedelta, timezone
from urllib import parse as urlparse

import hashlib
import json
from typing import Any

from app.services.integration_errors import IntegrationRequestError


def _pagination_config(endpoint: dict[str, Any]) -> dict[str, Any]:
    pagination = endpoint.get("pagination") or {}
    return pagination if isinstance(pagination, dict) else {}


def _page_fingerprint(rows: list[dict[str, Any]]) -> str:
    """Return a stable fingerprint for one provider page.

    Some APIs silently ignore an unknown page parameter and return the first
    page over and over. Without a guard, the sync would count the first 200
    products as new and every repeated page as updates. A canonical JSON hash
    lets the fetcher stop that corruption before any catalog transaction is
    committed.
    """

    # Sort the canonical rows as well as their keys. Some providers return the
    # same ignored page in a different order, which must still be recognised
    # as a repeated page.
    canonical_rows = sorted(
        json.dumps(
            row,
            ensure_ascii=False,
            sort_keys=True,
            separators=(",", ":"),
            default=str,
        )
        for row in rows
    )
    payload = "\n".join(canonical_rows)
    return hashlib.sha256(payload.encode("utf-8")).hexdigest()


def _incremental_config(endpoint: dict[str, Any]) -> dict[str, Any]:
    """Return a bounded optional watermark configuration for an endpoint.

    Incremental sync is deliberately opt-in.  Existing origins therefore keep
    their current full-catalog behavior until the provider's updated-record
    query parameter has been configured and a successful catalog run has
    established the first watermark.
    """

    incremental = endpoint.get("incremental") or {}
    if not isinstance(incremental, dict) or incremental.get("enabled") is not True:
        return {}
    query_param = str(incremental.get("query_param") or incremental.get("updated_since_param") or "updated_since").strip()
    if not query_param:
        raise IntegrationRequestError("El parámetro de sincronización incremental no puede estar vacío.")
    try:
        lookback_minutes = int(incremental.get("lookback_minutes") or 5)
    except (TypeError, ValueError) as exc:
        raise IntegrationRequestError("El margen de seguridad incremental debe ser un número entero.") from exc
    value_format = str(incremental.get("format") or "iso8601").strip().lower()
    if value_format not in {"iso8601", "date", "unix_seconds", "unix_milliseconds"}:
        raise IntegrationRequestError(
            "El formato incremental debe ser iso8601, date, unix_seconds o unix_milliseconds."
        )
    return {
        "enabled": True,
        "query_param": query_param,
        "lookback_minutes": min(1440, max(0, lookback_minutes)),
        "format": value_format,
    }


def _cursor_config(pagination: dict[str, Any]) -> dict[str, Any]:
    """Normalize a cursor pagination config without allowing unbounded loops."""

    cursor_param = str(pagination.get("cursor_param") or "cursor").strip()
    next_cursor_path = str(
        pagination.get("next_cursor_path") or pagination.get("next_path") or "meta.next_cursor"
    ).strip()
    if not cursor_param or not next_cursor_path:
        raise IntegrationRequestError("La paginación por cursor requiere cursor_param y next_cursor_path.")
    try:
        per_page = max(1, int(pagination.get("per_page") or 50))
        max_pages = max(1, int(pagination.get("max_pages") or 1000))
    except (TypeError, ValueError) as exc:
        raise IntegrationRequestError("La configuración de paginación debe usar números válidos.") from exc
    return {
        "cursor_param": cursor_param,
        "next_cursor_path": next_cursor_path,
        "per_page_param": str(pagination.get("per_page_param") or "per_page"),
        "per_page": per_page,
        "max_pages": max_pages,
        "start_cursor": pagination.get("start_cursor"),
    }


def _inventory_batch_config(endpoint: dict[str, Any]) -> dict[str, Any]:
    """Return a safe SKU-batch configuration for inventory endpoints.

    Providers commonly cap the bulk inventory endpoint at 100 SKU values. The
    cap is enforced here even if a source was configured manually with a larger
    value, so a bad configuration can never produce an oversized request.
    """

    batch = endpoint.get("batch") or endpoint.get("sku_batch") or {}
    if not isinstance(batch, dict) or batch.get("enabled") is not True:
        return {}
    query_param = str(batch.get("query_param") or batch.get("sku_query_param") or "skus").strip()
    if not query_param:
        raise IntegrationRequestError("El parámetro de lotes de inventario no puede estar vacío.")
    try:
        requested_size = int(batch.get("size") or batch.get("batch_size") or 100)
    except (TypeError, ValueError) as exc:
        raise IntegrationRequestError("El tamaño de lote de inventario debe ser un número entero.") from exc
    return {
        "enabled": True,
        "query_param": query_param,
        "size": min(100, max(1, requested_size)),
    }


def _url_with_query(url: str, params: dict[str, Any]) -> str:
    """Add or replace query parameters while preserving existing endpoint parameters."""
    parsed = urlparse.urlsplit(url)
    query = dict(urlparse.parse_qsl(parsed.query, keep_blank_values=True))
    query.update({str(key): str(value) for key, value in params.items() if key and value is not None})
    return urlparse.urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, urlparse.urlencode(query), parsed.fragment)
    )


def _incremental_request_url(
    source: Any,
    entity: str,
    endpoint: dict[str, Any],
    url: str,
) -> tuple[str, str | None]:
    """Add the previous successful catalog watermark when configured."""

    if entity != "products":
        return url, None
    incremental = _incremental_config(endpoint)
    watermark = getattr(source, "last_catalog_synced_at", None)
    if not incremental or watermark is None:
        return url, None
    if not isinstance(watermark, datetime):
        raise IntegrationRequestError("La marca de tiempo de catálogo guardada no es válida.")
    if watermark.tzinfo is not None:
        watermark = watermark.astimezone(timezone.utc).replace(tzinfo=None)
    watermark = watermark - timedelta(minutes=incremental["lookback_minutes"])
    value_format = incremental["format"]
    if value_format == "date":
        value = watermark.date().isoformat()
    elif value_format == "unix_seconds":
        value = str(int(watermark.replace(tzinfo=timezone.utc).timestamp()))
    elif value_format == "unix_milliseconds":
        value = str(int(watermark.replace(tzinfo=timezone.utc).timestamp() * 1000))
    else:
        value = f"{watermark.isoformat(timespec='seconds')}Z"
    return _url_with_query(url, {incremental["query_param"]: value}), value
