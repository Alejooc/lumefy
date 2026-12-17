import pytest
from types import SimpleNamespace

from app.services.storefront_domains import (
    domain_verification_record,
    domain_verification_value,
    normalize_custom_domain,
    serialize_domain,
)


def test_custom_domain_normalizes_case_trailing_dot_and_idna():
    assert normalize_custom_domain("  Tienda.Mañana.COM. ") == "tienda.xn--maana-pta.com"


@pytest.mark.parametrize(
    "value",
    ["", "localhost", "127.0.0.1", "https://shop.example.com", "shop.example.com:443",
     "*.example.com", "-bad.example.com", "bad-.example.com", "singlelabel"],
)
def test_custom_domain_rejects_non_host_or_invalid_domain(value):
    with pytest.raises(ValueError):
        normalize_custom_domain(value)


def test_domain_verification_instructions_are_stable():
    assert domain_verification_record("shop.example.com") == "_lumefy-verification.shop.example.com"
    assert domain_verification_value("token-123") == "lumefy-verification=token-123"


@pytest.mark.parametrize("token", [None, "token-123"])
def test_domain_serialization_preserves_fields_and_optional_dns_instructions(token):
    domain = SimpleNamespace(
        id="domain-id", storefront_id="store-id", domain="shop.example.com",
        is_primary=True, is_verified=bool(token), verification_token=token,
        verified_at="verified-at" if token else None, provisioning_status="READY",
        provisioning_attempts=2, provisioning_error=None,
        provisioning_next_attempt_at=None, provisioning_last_attempt_at="attempted-at",
        provisioned_at="provisioned-at" if token else None, company_id="company-id",
        created_at="created-at", updated_at="updated-at", is_active=True,
    )
    result = serialize_domain(
        domain,
        response_factory=lambda **fields: fields,
        record_builder=domain_verification_record,
        value_builder=domain_verification_value,
    )

    assert result["domain"] == "shop.example.com"
    assert result["provisioning_status"] == "READY"
    assert result["provisioning_attempts"] == 2
    assert result["verification_token"] == token
    assert result["verification_record"] == (
        "_lumefy-verification.shop.example.com" if token else None
    )
    assert result["verification_value"] == (
        "lumefy-verification=token-123" if token else None
    )
