from io import BytesIO
from urllib.error import HTTPError
from unittest.mock import Mock

import pytest

from app.services.integration_errors import IntegrationRequestError
from app.services.integration_http import read_limited, request_json_sync, retry_delay


def test_retry_delay_uses_exponential_backoff_and_caps_provider_value():
    assert retry_delay(0, base_seconds=0.5, max_seconds=4) == 0.5
    assert retry_delay(3, base_seconds=0.5, max_seconds=4) == 4
    assert retry_delay(2, "2.5", base_seconds=0.5, max_seconds=4) == 2.5
    assert retry_delay(1, "invalid", base_seconds=0.5, max_seconds=4) == 1
    assert retry_delay(0, "-3", base_seconds=0.5, max_seconds=4) == 0


def test_read_limited_accepts_bounded_body_and_rejects_declared_or_actual_overflow():
    assert read_limited(BytesIO(b"abc"), limit=3, too_large_message="too big") == b"abc"
    declared = BytesIO(b"abc")
    declared.headers = {"Content-Length": "4"}
    with pytest.raises(IntegrationRequestError) as declared_error:
        read_limited(declared, limit=3, too_large_message="too big")
    assert declared_error.value.status_code == 413

    actual = BytesIO(b"abcd")
    with pytest.raises(IntegrationRequestError) as actual_error:
        read_limited(actual, limit=3, too_large_message="too big")
    assert actual_error.value.status_code == 413


def test_read_limited_rejects_malformed_content_length():
    response = BytesIO(b"abc")
    response.headers = {"Content-Length": "unknown"}
    with pytest.raises(IntegrationRequestError, match="tamaño de respuesta inválido"):
        read_limited(response, limit=10, too_large_message="too big")


def test_request_json_retries_transient_provider_error_and_recovers_without_sleeping():
    response = BytesIO(b'{"data": [{"id": "late-product"}]}')
    response.__enter__ = lambda: response
    response.__exit__ = lambda *_args: False
    response.getcode = lambda: 200
    response.headers = {}
    opener = Mock()
    opener.open.side_effect = [
        HTTPError("https://provider.test/products", 502, "bad gateway", {}, BytesIO(b"temporary")),
        response,
    ]
    sleep = Mock()

    status, payload = request_json_sync(
        "https://provider.test/products", {}, method="GET", json_body=None,
        validate_outbound_url=lambda _url: None, validate_url_syntax=lambda value: value,
        origin=lambda _url: "https://provider.test", request_factory=lambda *args, **kwargs: (args, kwargs),
        opener_factory=lambda *_args: opener, redirect_handler_factory=lambda _origin: object(),
        retry_delay_fn=lambda _attempt, _retry_after=None: 0, read_limited_fn=read_limited,
        retry_attempts=1, request_timeout=1, max_response_bytes=1024, sleep=sleep,
    )

    assert status == 200
    assert payload == {"data": [{"id": "late-product"}]}
    assert opener.open.call_count == 2
    sleep.assert_called_once_with(0)
