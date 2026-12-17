import pytest

from app.services.integration_errors import IntegrationRequestError
from app.services.integration_payloads import cursor_value, extract_entity_rows


def test_extract_entity_rows_reads_configured_envelopes_and_filters_invalid_rows():
    assert extract_entity_rows(
        {"data": {"items": [{"id": 1}, "invalid", {"id": 2}]}},
        {"data_path": "data"}, "products", 200,
    ) == [{"id": 1}, {"id": 2}]


def test_extract_entity_rows_accepts_flat_catalog_and_rejects_invalid_shapes():
    assert extract_entity_rows({"sku": "A-1", "stock": 0}, {}, "inventory", 200) == [
        {"sku": "A-1", "stock": 0}
    ]
    with pytest.raises(IntegrationRequestError) as error:
        extract_entity_rows({"data": "not rows"}, {"data_path": "data"}, "orders", 502)
    assert error.value.status_code == 502


def test_cursor_value_unwraps_provider_cursor_objects():
    assert cursor_value({"next": {"cursor": "abc"}}, "next") == "abc"
    assert cursor_value({"next": "page-2"}, "next") == "page-2"
