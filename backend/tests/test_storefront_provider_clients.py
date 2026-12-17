import pytest
import requests

from app.services.storefront_provider_clients import (
    PaymentProviderError,
    create_addi_checkout_url,
    create_mercadopago_checkout_url,
    fetch_wompi_transaction,
)


class _Response:
    def __init__(self, status_code=200, payload=None, headers=None):
        self.status_code = status_code
        self._payload = payload or {}
        self.headers = headers or {}

    def json(self):
        return self._payload


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("sandbox", "expected"),
    [(True, "https://sandbox.test"), (False, "https://live.test")],
)
async def test_mercadopago_client_selects_mode_and_preserves_request(sandbox, expected):
    calls = []

    def requester(url, **kwargs):
        calls.append((url, kwargs))
        return _Response(payload={"sandbox_init_point": "https://sandbox.test", "init_point": "https://live.test"})

    result = await create_mercadopago_checkout_url(
        {"items": []}, "secret", is_sandbox=sandbox, requester=requester
    )
    assert result == expected
    assert calls == [(
        "https://api.mercadopago.com/checkout/preferences",
        {
            "headers": {"Authorization": "Bearer secret", "Content-Type": "application/json"},
            "json": {"items": []}, "timeout": 15,
        },
    )]


@pytest.mark.asyncio
async def test_mercadopago_client_rejects_provider_error_and_missing_url():
    with pytest.raises(PaymentProviderError, match="could not create"):
        await create_mercadopago_checkout_url({}, "token", is_sandbox=True, requester=lambda *_a, **_k: _Response(400))
    with pytest.raises(PaymentProviderError, match="did not return"):
        await create_mercadopago_checkout_url({}, "token", is_sandbox=True, requester=lambda *_a, **_k: _Response())


@pytest.mark.asyncio
async def test_addi_client_authenticates_then_creates_non_followed_redirect():
    calls = []
    responses = iter([
        _Response(payload={"access_token": "oauth-token"}),
        _Response(status_code=302, headers={"Location": "https://addi.test/application/1"}),
    ])

    def requester(url, **kwargs):
        calls.append((url, kwargs))
        return next(responses)

    result = await create_addi_checkout_url(
        auth_url="https://auth.test/token", application_url="https://api.test/applications",
        audience="https://api.test", client_id="client", client_secret="secret",
        application={"sale": "id"}, requester=requester,
    )
    assert result == "https://addi.test/application/1"
    assert calls[0][0] == "https://auth.test/token"
    assert calls[0][1]["json"] == {
        "audience": "https://api.test", "grant_type": "client_credentials",
        "client_id": "client", "client_secret": "secret",
    }
    assert calls[1] == (
        "https://api.test/applications",
        {
            "headers": {"Authorization": "Bearer oauth-token", "Content-Type": "application/json"},
            "json": {"sale": "id"}, "timeout": 20, "allow_redirects": False,
        },
    )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("responses", "message"),
    [
        ([_Response(401)], "could not authenticate"),
        ([_Response(payload={"access_token": "token"}), _Response(200)], "could not create"),
        ([_Response(payload={"access_token": "token"}), _Response(302)], "could not create"),
    ],
)
async def test_addi_client_maps_auth_and_application_failures(responses, message):
    pending = iter(responses)
    with pytest.raises(PaymentProviderError, match=message):
        await create_addi_checkout_url(
            auth_url="https://auth.test/token", application_url="https://api.test/applications",
            audience="api", client_id="client", client_secret="secret", application={},
            requester=lambda *_args, **_kwargs: next(pending),
        )


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("sandbox", "base_url"),
    [(True, "https://sandbox.wompi.co/v1"), (False, "https://production.wompi.co/v1")],
)
async def test_wompi_status_client_selects_mode_and_validates_response(sandbox, base_url):
    calls = []

    def requester(url, **kwargs):
        calls.append((url, kwargs))
        return _Response(payload={"data": {"id": "transaction-1", "status": "APPROVED"}})

    data = await fetch_wompi_transaction("transaction-1", is_sandbox=sandbox, requester=requester)
    assert data == {"id": "transaction-1", "status": "APPROVED"}
    assert calls == [(base_url + "/transactions/transaction-1", {"timeout": 15})]


@pytest.mark.asyncio
async def test_wompi_status_client_preserves_provider_400_and_maps_transport_errors():
    with pytest.raises(PaymentProviderError) as provider_error:
        await fetch_wompi_transaction(
            "tx", is_sandbox=True, requester=lambda *_a, **_k: _Response(404)
        )
    assert provider_error.value.status_code == 400
    with pytest.raises(PaymentProviderError) as transport_error:
        await fetch_wompi_transaction(
            "tx", is_sandbox=True,
            requester=lambda *_a, **_k: (_ for _ in ()).throw(requests.Timeout("offline")),
        )
    assert transport_error.value.status_code == 502
    with pytest.raises(PaymentProviderError) as payload_error:
        await fetch_wompi_transaction(
            "tx", is_sandbox=True, requester=lambda *_a, **_k: _Response(payload={"data": []})
        )
    assert payload_error.value.status_code == 502
