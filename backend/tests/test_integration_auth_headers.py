import base64
from types import SimpleNamespace

import pytest

from app.services.integration_auth_headers import build_auth_headers


@pytest.mark.parametrize(
    ("auth_type", "credentials", "configuration", "expected"),
    [
        ("none", {}, {}, {}),
        ("bearer", {"access_token": "token"}, {}, {"Authorization": "Bearer token"}),
        ("api_key", {"api_key": 42}, {"api_key_header": "X-Shop-Key"}, {"X-Shop-Key": "42"}),
        ("apikey", {"token": "key"}, {}, {"X-API-Key": "key"}),
        ("custom_headers", {"headers": {"X-Shop": 1}}, {}, {"X-Shop": "1"}),
        (
            "basic",
            {"username": "user", "password": "pass"},
            {},
            {"Authorization": "Basic " + base64.b64encode(b"user:pass").decode("ascii")},
        ),
    ],
)
def test_build_auth_headers_preserves_provider_auth_contract(auth_type, credentials, configuration, expected):
    source = SimpleNamespace(auth_type=auth_type, credentials=credentials, configuration=configuration)
    headers = build_auth_headers(source)
    assert headers["Accept"] == "application/json"
    assert headers["User-Agent"] == "Lumefy-Integration/1.0"
    for name, value in expected.items():
        assert headers[name] == value
