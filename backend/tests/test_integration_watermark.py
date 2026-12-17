from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest

from app.services.integration_pagination import _incremental_request_url


@pytest.mark.parametrize("format,multiplier", [("unix_seconds", 1), ("unix_milliseconds", 1000)])
@pytest.mark.parametrize("watermark", [
    datetime(2026, 12, 15, 12, 30),
    datetime(2026, 12, 15, 7, 30, tzinfo=timezone(timedelta(hours=-5))),
])
def test_incremental_epoch_is_utc_for_naive_and_aware_watermarks(format, multiplier, watermark):
    endpoint = {"incremental": {"enabled": True, "query_param": "since", "format": format}}
    source = SimpleNamespace(last_catalog_synced_at=watermark)
    url, value = _incremental_request_url(source, "products", endpoint, "https://example.com/products?limit=20")
    expected = str(int(datetime(2026, 12, 15, 12, 25, tzinfo=timezone.utc).timestamp() * multiplier))
    assert value == expected
    assert parse_qs(urlsplit(url).query) == {"limit": ["20"], "since": [expected]}


def test_incremental_is_only_applied_to_products():
    source = SimpleNamespace(last_catalog_synced_at=datetime.now(timezone.utc))
    endpoint = {"incremental": {"enabled": True}}
    assert _incremental_request_url(source, "orders", endpoint, "https://example.com") == ("https://example.com", None)
