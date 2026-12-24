import pytest
from types import SimpleNamespace
from urllib.parse import urlencode, urlparse

from app.services.integration_errors import IntegrationRequestError
from app.services.integration_pagination import (
    _cursor_config, _incremental_config, _inventory_batch_config,
    _page_fingerprint, _pagination_config,
)
from app.services.integration_cursor_fetch import fetch_cursor_entity
from app.services import integration_service


def test_page_fingerprint_ignores_row_and_key_order():
    assert _page_fingerprint([{"id": 1, "name": "A"}, {"id": 2}]) == _page_fingerprint(
        [{"id": 2}, {"name": "A", "id": 1}]
    )
    assert _page_fingerprint([{"id": 1}]) != _page_fingerprint([{"id": 2}])


def test_pagination_configuration_is_bounded_and_opt_in():
    assert _pagination_config({"pagination": None}) == {}
    assert _incremental_config({}) == {}
    assert _inventory_batch_config({}) == {}
    assert _inventory_batch_config({"batch": {"enabled": True, "size": 500}})["size"] == 100
    assert _incremental_config({"incremental": {"enabled": True, "lookback_minutes": 2000}})["lookback_minutes"] == 1440
    assert _cursor_config({"per_page": 0, "max_pages": -2})["max_pages"] == 1
    with pytest.raises(IntegrationRequestError):
        _cursor_config({"max_pages": "invalid"})
    with pytest.raises(IntegrationRequestError):
        _incremental_config({"incremental": {"enabled": True, "format": "unknown"}})


@pytest.mark.asyncio
async def test_second_rest_shape_uses_configured_cursor_and_result_path_without_provider_branch():
    source = SimpleNamespace(configuration={})
    requests = []

    async def request_json(url, headers):
        requests.append(url)
        if "after=" not in url:
            return 200, {"results": [{"id": "ext-1", "name": "Mesa"}], "paging": {"next": "abc"}}
        return 200, {"results": [{"id": "ext-2", "name": "Silla"}], "paging": {"next": None}}

    async def noop_report(*args, **kwargs):
        return None

    endpoint = {"data_path": "results"}
    pagination = {"cursor_param": "after", "next_cursor_path": "paging.next", "per_page_param": "limit",
                  "per_page": 25, "max_pages": 4}
    rows = await fetch_cursor_entity(
        source, "products", endpoint, "https://catalog.example/v3/items", {}, pagination,
        cursor_config=_cursor_config,
        url_with_query=lambda url, params: f"{url}?{urlencode(params)}",
        validate_url_syntax=lambda value: urlparse(value),
        origin=lambda parsed: (parsed.scheme, parsed.netloc),
        request_json=request_json,
        extract_entity_rows=lambda payload, _endpoint, _entity, _status: payload.get("results", []),
        as_float=lambda value: float(value) if value is not None else None,
        report_progress=noop_report,
        cursor_value=lambda payload, path: payload.get(path.split(".")[0], {}).get(path.split(".")[1]),
        normalize_catalog_rows=lambda _source, values: values,
    )

    assert [row["id"] for row in rows] == ["ext-1", "ext-2"]
    assert "limit=25" in requests[0] and "after=abc" in requests[1]


@pytest.mark.asyncio
async def test_custom_rest_vendor_envelope_flows_through_shared_integration_fetch(monkeypatch):
    source = SimpleNamespace(
        provider_key="custom_rest", base_url="https://api.vendor.test", auth_type="none", credentials={},
        configuration={"endpoints": {"products": {
            "path": "/v3/items", "data_path": "results", "id_path": "id",
            "pagination": {"enabled": True, "type": "cursor", "cursor_param": "after",
                           "next_cursor_path": "paging.next", "per_page_param": "limit", "per_page": 25,
                           "max_pages": 4},
        }}},
    )
    requested = []

    async def mock_response(url, _headers):
        requested.append(url)
        if "after=" not in url:
            return 200, {"results": [{"id": "second-api-1", "name": "Mesa"}],
                         "paging": {"next": "page-token-2"}}
        return 200, {"results": [{"id": "second-api-2", "name": "Silla"}], "paging": {"next": None}}

    monkeypatch.setattr(integration_service, "_request_json", mock_response)
    products = await integration_service._fetch_entity(source, "products")
    assert [row["id"] for row in products] == ["second-api-1", "second-api-2"]
    assert len(requested) == 2 and "after=page-token-2" in requested[1]
