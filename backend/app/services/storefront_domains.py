from __future__ import annotations

import re
from typing import Any, Callable


def normalize_custom_domain(value: str) -> str:
    """Normalize a hostname to IDNA ASCII and reject URL-like or invalid input."""
    domain = (value or "").strip().lower().rstrip(".")
    if not domain or "://" in domain or "/" in domain or ":" in domain or "@" in domain:
        raise ValueError("Ingresa solo el dominio, por ejemplo tienda.midominio.com.")
    try:
        domain = domain.encode("idna").decode("ascii")
    except UnicodeError as exc:
        raise ValueError("El dominio no es válido.") from exc
    if len(domain) > 253 or domain in {"localhost", "127.0.0.1"} or "." not in domain:
        raise ValueError("Ingresa un dominio público válido.")
    for label in domain.split("."):
        if not label or len(label) > 63 or not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]*[a-z0-9])?", label):
            raise ValueError("El dominio no es válido.")
    return domain


def domain_verification_record(domain: str) -> str:
    return f"_lumefy-verification.{domain}"


def domain_verification_value(token: str) -> str:
    return f"lumefy-verification={token}"


def serialize_domain(
    domain: Any,
    *,
    response_factory: Callable[..., Any],
    record_builder: Callable[[str], str],
    value_builder: Callable[[str], str],
) -> Any:
    """Build the stable API view of a custom domain and its DNS instructions."""
    token = domain.verification_token
    return response_factory(
        id=domain.id,
        storefront_id=domain.storefront_id,
        domain=domain.domain,
        is_primary=domain.is_primary,
        is_verified=domain.is_verified,
        verification_token=token,
        verification_record=record_builder(domain.domain) if token else None,
        verification_value=value_builder(token) if token else None,
        verified_at=domain.verified_at,
        provisioning_status=domain.provisioning_status,
        provisioning_attempts=domain.provisioning_attempts,
        provisioning_error=domain.provisioning_error,
        provisioning_next_attempt_at=domain.provisioning_next_attempt_at,
        provisioning_last_attempt_at=domain.provisioning_last_attempt_at,
        provisioned_at=domain.provisioned_at,
        company_id=domain.company_id,
        created_at=domain.created_at,
        updated_at=domain.updated_at,
        is_active=domain.is_active,
    )
