from io import BytesIO

import pytest

from app.services.integration_errors import IntegrationRequestError
from app.services.integration_http import read_limited, retry_delay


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
