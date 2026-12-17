from types import SimpleNamespace

from app.services.integration_endpoints import endpoint_config


def test_endpoint_config_preserves_string_and_dictionary_overrides():
    source = SimpleNamespace(configuration={
        "products_endpoint": "/products",
        "endpoints": {"inventory": {"path": "/stock", "data_path": "rows"}},
    }, provider_key="other")

    assert endpoint_config(source, "products") == {"path": "/products"}
    assert endpoint_config(source, "inventory") == {"path": "/stock", "data_path": "rows"}
    assert endpoint_config(source, "unknown") == {}


def test_endpoint_config_keeps_legacy_eleganthome_orders_and_allows_override():
    legacy = SimpleNamespace(configuration={}, provider_key="eleganthome")
    result = endpoint_config(legacy, "orders")
    assert result["path"] == "/api/external/orders"
    assert result["pagination"]["max_pages"] == 1000
    assert result["detail_path"] == "/api/external/orders/{id}"

    override = {"path": "/v2/orders"}
    configured = SimpleNamespace(configuration={"endpoints": {"orders": override}}, provider_key="eleganthome")
    assert endpoint_config(configured, "orders") is override
