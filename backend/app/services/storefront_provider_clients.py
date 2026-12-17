"""HTTP clients for public storefront payment providers."""

from __future__ import annotations

from typing import Any, Callable

import requests

from app.services.storefront_gateway_http import post_gateway_request, request_gateway


class PaymentProviderError(ValueError):
    """A payment provider could not create the requested checkout."""

    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


async def fetch_wompi_transaction(
    transaction_id: str,
    *,
    is_sandbox: bool,
    requester: Callable[..., Any] = requests.get,
) -> dict[str, Any]:
    base_url = "https://sandbox.wompi.co/v1" if is_sandbox else "https://production.wompi.co/v1"
    detail = "Could not verify Wompi transaction status"
    try:
        response = await request_gateway(
            requester, f"{base_url}/transactions/{transaction_id}", timeout=15
        )
        if response.status_code >= 400:
            raise PaymentProviderError(detail)
        payload = response.json()
    except PaymentProviderError:
        raise
    except (requests.RequestException, ValueError) as exc:
        raise PaymentProviderError(detail, status_code=502) from exc
    if not isinstance(payload, dict) or not isinstance(payload.get("data"), dict):
        raise PaymentProviderError("Invalid Wompi transaction response", status_code=502)
    return payload["data"]


async def create_mercadopago_checkout_url(
    preference: dict[str, Any],
    access_token: str,
    *,
    is_sandbox: bool,
    requester: Callable[..., Any] = requests.post,
) -> str:
    response = await post_gateway_request(
        requester,
        "https://api.mercadopago.com/checkout/preferences",
        headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
        json=preference,
        timeout=15,
    )
    if response.status_code >= 400:
        raise PaymentProviderError("Mercado Pago could not create the checkout preference")
    result = response.json() or {}
    checkout_url = result.get("sandbox_init_point") if is_sandbox else result.get("init_point")
    if not checkout_url:
        raise PaymentProviderError("Mercado Pago did not return a checkout URL")
    return checkout_url


async def create_addi_checkout_url(
    *,
    auth_url: str,
    application_url: str,
    audience: str,
    client_id: str,
    client_secret: str,
    application: dict[str, Any],
    requester: Callable[..., Any] = requests.post,
) -> str:
    auth_response = await post_gateway_request(
        requester,
        auth_url,
        json={
            "audience": audience,
            "grant_type": "client_credentials",
            "client_id": client_id,
            "client_secret": client_secret,
        },
        timeout=15,
    )
    if auth_response.status_code >= 400:
        raise PaymentProviderError("Addi could not authenticate the configured merchant")
    auth_payload = auth_response.json() or {}
    if not auth_payload.get("access_token"):
        raise PaymentProviderError("Addi could not authenticate the configured merchant")
    response = await post_gateway_request(
        requester,
        application_url,
        headers={"Authorization": f"Bearer {auth_payload['access_token']}", "Content-Type": "application/json"},
        json=application,
        timeout=20,
        allow_redirects=False,
    )
    checkout_url = response.headers.get("Location")
    if response.status_code not in {301, 302, 303} or not checkout_url:
        raise PaymentProviderError("Addi could not create the credit application")
    return checkout_url
