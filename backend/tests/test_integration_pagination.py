import pytest

from app.services.integration_errors import IntegrationRequestError
from app.services.integration_pagination import (
    _cursor_config, _incremental_config, _inventory_batch_config,
    _page_fingerprint, _pagination_config,
)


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
