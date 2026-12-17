from types import SimpleNamespace

import pytest

from app.services.integration_errors import IntegrationRequestError
from app.services.integration_preview import (
    preview_mapped_item,
    preview_error,
    preview_request_details,
    safe_preview_url,
)


def source_for(configuration: dict) -> SimpleNamespace:
    return SimpleNamespace(configuration=configuration, provider_key="sample")


def test_safe_preview_url_redacts_sensitive_query_parameters() -> None:
    value = safe_preview_url("https://provider.test/items?access_token=secret&api_key=abc&page=2#items")

    assert value == "https://provider.test/items?access_token=%2A%2A%2A&api_key=%2A%2A%2A&page=2#items"


def test_preview_request_details_builds_bounded_page_request_and_preserves_query() -> None:
    source = source_for({"endpoints": {"products": {
        "path": "/items?locale=es",
        "pagination": {
            "enabled": True,
            "type": "page",
            "page_param": "p",
            "per_page_param": "limit",
            "start_page": 3,
            "per_page": 25,
        },
    }}})

    endpoint, url, paginated, page, page_size = preview_request_details(
        source, "products", url_for=lambda _, path: f"https://provider.test{path}"
    )

    assert endpoint["path"] == "/items?locale=es"
    assert url == "https://provider.test/items?locale=es&p=3&limit=25"
    assert (paginated, page, page_size) == (True, 3, 25)


def test_preview_request_details_supports_cursor_and_rejects_unknown_type() -> None:
    source = source_for({"endpoints": {"products": {
        "path": "/items",
        "pagination": {"enabled": True, "type": "cursor", "per_page_param": "count", "per_page": 40},
    }}})
    url_for = lambda _, path: f"https://provider.test{path}"

    _, url, paginated, page, page_size = preview_request_details(source, "products", url_for=url_for)
    assert url == "https://provider.test/items?count=40"
    assert (paginated, page, page_size) == (True, 1, 40)

    source.configuration["endpoints"]["products"]["pagination"]["type"] = "offset"
    with pytest.raises(IntegrationRequestError):
        preview_request_details(source, "products", url_for=url_for)


def test_preview_error_keeps_status_and_redacts_provider_credentials() -> None:
    source = source_for({"endpoints": {"products": {"path": "/items?token=private"}}})

    class ProviderError(Exception):
        status_code = 503

    result = preview_error(
        source,
        "products",
        ProviderError("provider unavailable"),
        request_details=lambda value, entity: preview_request_details(
            value, entity, url_for=lambda _, path: f"https://provider.test{path}"
        ),
    )

    assert result["status_code"] == 503
    assert result["request_url"] == "https://provider.test/items?token=%2A%2A%2A"
    assert result["error"] == "provider unavailable"


def test_preview_mapping_keeps_product_and_inventory_contracts() -> None:
    product = preview_mapped_item(
        {"id": "p-1", "title": "Camisa", "sale_price": "125,50", "brand": {"name": "Lumefy"}},
        {},
        "products",
    )
    inventory = preview_mapped_item({"product_sku": "SKU-1", "available": "4"}, {}, "inventory")

    assert product["external_id"] == "p-1"
    assert product["name"] == "Camisa"
    assert product["price"] == 125.5
    assert product["brand"] == "Lumefy"
    assert inventory == {"external_id": None, "sku": "SKU-1", "quantity": 4.0}
