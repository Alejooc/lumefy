"""Build safe provider previews without coupling them to the sync runner."""

from __future__ import annotations

from typing import Any, Callable
from urllib import parse as urlparse

from app.services.integration_endpoints import endpoint_config
from app.services.integration_errors import IntegrationRequestError
from app.services.integration_field_map import field_map, mapped_value
from app.services.integration_pagination import _cursor_config, _pagination_config, _url_with_query
from app.services.integration_values import as_float, as_text


def safe_preview_url(url: str) -> str:
    sensitive_markers = ("token", "key", "secret", "password", "authorization", "auth")
    parsed = urlparse.urlsplit(url)
    query = []
    for key, value in urlparse.parse_qsl(parsed.query, keep_blank_values=True):
        safe_value = "***" if any(marker in key.lower() for marker in sensitive_markers) else value
        query.append((key, safe_value))
    return urlparse.urlunsplit(
        (parsed.scheme, parsed.netloc, parsed.path, urlparse.urlencode(query), parsed.fragment)
    )


def preview_request_details(
    source: Any, entity: str, *, url_for: Callable[[Any, str | None], str]
) -> tuple[dict[str, Any], str | None, bool, int | None, int | None]:
    endpoint = endpoint_config(source, entity)
    path = endpoint.get("path")
    if not path:
        return endpoint, None, False, None, None

    url = url_for(source, str(path))
    pagination = _pagination_config(endpoint)
    if not pagination.get("enabled", False):
        return endpoint, url, False, None, None
    pagination_type = str(pagination.get("type", "page")).lower()
    if pagination_type == "cursor":
        cursor_config = _cursor_config(pagination)
        request_url = _url_with_query(url, {cursor_config["per_page_param"]: cursor_config["per_page"]})
        return endpoint, request_url, True, 1, cursor_config["per_page"]
    if pagination_type != "page":
        raise IntegrationRequestError("La paginación configurada debe usar el tipo 'page' o 'cursor'.")
    try:
        page = max(1, int(pagination.get("start_page") or 1))
        per_page = max(1, int(pagination.get("per_page") or 50))
    except (TypeError, ValueError) as exc:
        raise IntegrationRequestError("La configuración de paginación debe usar números válidos.") from exc
    request_url = _url_with_query(
        url,
        {
            str(pagination.get("page_param") or "page"): page,
            str(pagination.get("per_page_param") or "per_page"): per_page,
        },
    )
    return endpoint, request_url, True, page, per_page


def preview_mapped_item(item: dict[str, Any], mapping: dict[str, Any], entity: str) -> dict[str, Any]:
    if entity == "products":
        return {
            "external_id": mapped_value(
                item, mapping, "product.external_id", "id", "external_id", "uuid", "product_id"
            ),
            "name": mapped_value(item, mapping, "product.name", "name", "title", "product_name"),
            "sku": mapped_value(item, mapping, "product.sku", "sku", "code", "reference"),
            "price": as_float(mapped_value(item, mapping, "product.price", "price", "sale_price")),
            "cost": as_float(mapped_value(item, mapping, "product.cost", "cost", "purchase_price")),
            "brand": as_text(
                mapped_value(
                    item,
                    mapping,
                    "product.brand.name",
                    "brand_name",
                    "brand",
                    "manufacturer",
                    "manufacturer_name",
                    "marca",
                ),
                "name", "title", "label",
            ),
            "weight": as_float(
                mapped_value(item, mapping, "product.weight", "weight", "weight_kg", "peso", "peso_kg")
            ),
            "volume": as_float(
                mapped_value(item, mapping, "product.volume", "volume", "volume_l", "volumen", "volumen_l")
            ),
        }
    return {
        "external_id": mapped_value(
            item, mapping, "inventory.external_id", "product_id", "product_external_id", "external_id", "id"
        ),
        "sku": mapped_value(
            item, mapping, "inventory.sku", "sku", "product_sku", "thosku", "item_code", "code", "reference"
        ),
        "quantity": as_float(mapped_value(
            item, mapping, "inventory.quantity", "quantity", "stock", "available", "available_stock",
            "qty", "existence", "existencias",
        )),
    }


def preview_error(
    source: Any,
    entity: str,
    exc: Exception,
    *,
    request_details: Callable[[Any, str], tuple[dict[str, Any], str | None, bool, int | None, int | None]],
) -> dict[str, Any]:
    endpoint = endpoint_config(source, entity)
    try:
        _, request_url, pagination_enabled, page, page_size = request_details(source, entity)
    except IntegrationRequestError:
        request_url, pagination_enabled, page, page_size = None, False, None, None
    return {
        "available": bool(request_url),
        "request_url": safe_preview_url(request_url) if request_url else None,
        "status_code": getattr(exc, "status_code", None),
        "pagination_enabled": pagination_enabled,
        "pagination_type": str(_pagination_config(endpoint).get("type", "page")) if request_url else None,
        "page": page,
        "page_size": page_size,
        "received_count": 0,
        "mapped": [],
        "raw": [],
        "error": str(exc),
    }
