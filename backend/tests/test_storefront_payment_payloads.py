import hashlib

import pytest

from app.services.storefront_payment_payloads import (
    build_addi_application_payload,
    GatewayPayloadError,
    build_mercadopago_preference,
    build_payu_checkout_payload,
    build_sistecredito_redirect,
    build_wompi_checkout_payload,
)


def test_wompi_payload_uses_server_amount_and_integrity_signature():
    checkout_url, payload = build_wompi_checkout_payload(
        currency="COP",
        amount=123.45,
        external_reference="sale-uuid",
        public_key="pub_test_key",
        integrity_secret="test_secret",
        return_url=None,
        configured_redirect_url=None,
        frontend_url="https://shop.example/",
        customer_full_name="Ana Prueba",
        customer_phone="3001234567",
        shipping_address={"line1": "Calle 1", "country": "co", "city": "Bogotá", "state": "Cundinamarca"},
    )
    fields = payload["fields"]
    expected = hashlib.sha256(b"sale-uuid12345COPtest_secret").hexdigest()
    assert checkout_url == "https://checkout.wompi.co/p/"
    assert payload["method"] == "GET"
    assert fields["amount-in-cents"] == "12345"
    assert fields["signature:integrity"] == expected
    assert fields["redirect-url"] == "https://shop.example/checkout/success"
    assert fields["customer-data:phone-number-prefix"] == "+57"
    assert fields["shipping-address:country"] == "CO"
    assert fields["shipping-address:name"] == "Ana Prueba"


@pytest.mark.parametrize(
    ("currency", "public_key", "secret", "message"),
    [
        ("USD", "pub", "secret", "COP only"),
        ("COP", None, "secret", "missing public key"),
        ("COP", "pub", None, "missing public key"),
    ],
)
def test_wompi_payload_rejects_unsupported_currency_or_missing_credentials(currency, public_key, secret, message):
    with pytest.raises(GatewayPayloadError, match=message):
        build_wompi_checkout_payload(
            currency=currency,
            amount=1,
            external_reference="sale",
            public_key=public_key,
            integrity_secret=secret,
            return_url=None,
            configured_redirect_url=None,
            frontend_url="https://shop.example",
        )


def test_payu_payload_uses_full_sale_id_and_configured_confirmation_url():
    sale_id = "cf3f68aa-9e45-4bf5-a479-e6107d65b814"
    url, payload = build_payu_checkout_payload(
        merchant_id="merchant-1",
        account_id="account-2",
        api_key="private-key",
        sale_id=sale_id,
        amount=99.5,
        currency="COP",
        is_sandbox=True,
        buyer_email="buyer@example.test",
        return_url=None,
        frontend_url="https://shop.example/",
        confirmation_url="https://api.example/{storefront_id}/confirm",
        storefront_id="store-3",
    )
    fields = payload["fields"]
    reference = "LUMEFY-" + sale_id
    signature = hashlib.md5(b"private-key~merchant-1~" + reference.encode() + b"~99.50~COP").hexdigest()
    assert url == "https://sandbox.checkout.payulatam.com/ppp-web-gateway-payu/"
    assert payload["method"] == "POST"
    assert fields["referenceCode"] == reference
    assert fields["amount"] == "99.50"
    assert fields["signature"] == signature
    assert fields["test"] == "1"
    assert fields["responseUrl"] == "https://shop.example/checkout/success"
    assert fields["confirmationUrl"] == "https://api.example/store-3/confirm"


def test_mercadopago_preference_preserves_lines_and_scoped_notification_url():
    from types import SimpleNamespace

    preference = build_mercadopago_preference(
        sale_items=[SimpleNamespace(
            product=SimpleNamespace(name="Camiseta"), quantity=2, price=25.5,
        )],
        external_reference="sale-4",
        customer_email="buyer@example.test",
        currency="COP",
        return_url="https://shop.example/thanks",
        notification_url="https://api.example/hooks/{storefront_id}",
        storefront_id="store-3",
    )
    assert preference["items"] == [{
        "title": "Camiseta", "quantity": 2, "unit_price": 25.5, "currency_id": "COP",
    }]
    assert preference["external_reference"] == "sale-4"
    assert preference["back_urls"] == {
        "success": "https://shop.example/thanks",
        "pending": "https://shop.example/thanks",
        "failure": "https://shop.example/thanks",
    }
    assert preference["notification_url"] == "https://api.example/hooks/store-3"


def test_addi_application_formats_order_lines_customer_and_addresses():
    from types import SimpleNamespace

    application = build_addi_application_payload(
        sale_id="sale-1",
        amount=100,
        shipping_amount=7.5,
        taxes_amount=19,
        currency="COP",
        sale_items=[SimpleNamespace(
            product=SimpleNamespace(sku="SKU-1", name="Producto uno"),
            product_id="product-1", quantity=2, price=50,
        )],
        document_id="123456",
        phone="3001234567",
        customer_name="Ana María Prueba",
        customer_email="buyer@example.test",
        shipping_line1="Calle 1",
        shipping_city="Cali",
        shipping_country="co",
        callback_url="https://api.example/callback",
        redirection_url="https://shop.example/return",
        logo_url="https://shop.example/logo.png",
        safe_float=lambda value, default=0.0: float(value or default),
    )
    assert application["orderId"] == "sale-1"
    assert application["shippingAmount"] == "7.50"
    assert application["totalTaxesAmount"] == "19.00"
    assert application["items"] == [{
        "sku": "SKU-1", "name": "Producto uno", "quantity": "2", "unitPrice": "50.00", "tax": "0.00",
    }]
    assert application["client"]["firstName"] == "Ana María"
    assert application["client"]["lastName"] == "Prueba"
    assert application["client"]["address"]["country"] == "CO"
    assert application["shippingAddress"] == application["billingAddress"]
    assert application["allyUrlRedirection"]["logoUrl"] == "https://shop.example/logo.png"


def test_sistecredito_checkout_redirect_keeps_secure_url_and_sandbox_fallback():
    live_url, live_instructions = build_sistecredito_redirect(
        configured_checkout_url="https://pay.example/checkout",
        is_sandbox=False,
        provider_name="Sistecrédito",
        return_url=None,
        frontend_url="https://shop.example",
        configured_instructions="Instrucción propia",
    )
    assert live_url == "https://pay.example/checkout"
    assert live_instructions == "Instrucción propia"

    test_url, test_instructions = build_sistecredito_redirect(
        configured_checkout_url="http://insecure.example",
        is_sandbox=True,
        provider_name="Sistecrédito",
        return_url=None,
        frontend_url="https://shop.example/",
    )
    assert test_url == "https://shop.example/checkout/success"
    assert "Simulación Sistecrédito" in test_instructions

    with pytest.raises(GatewayPayloadError, match="secure checkout URL"):
        build_sistecredito_redirect(
            configured_checkout_url="http://insecure.example",
            is_sandbox=False,
            provider_name="Sistecrédito",
            return_url=None,
            frontend_url="https://shop.example",
        )
