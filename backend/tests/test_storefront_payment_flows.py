from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest

from app.services.storefront_payment_flows import (
    PaymentFlowError,
    build_sandbox_checkout_fallback,
    prepare_local_payment_flow,
)


def _whatsapp_inputs():
    storefront = SimpleNamespace(name="Tienda")
    order = SimpleNamespace(
        currency="COP", customer_name="Ana", customer_email="ana@example.com", customer_phone=None,
        customer_document_id=None, shipping_line1="Calle 1", shipping_city="Bogotá", shipping_state=None,
        shipping_country="CO", shipping_postal_code=None, shipping_method_name=None,
        shipping_rule_name=None, buyer_note=None,
    )
    sale = SimpleNamespace(
        id="12345678-abcd", items=[], subtotal=10000, discount=0, shipping_cost=0, tax=0, total=10000,
    )
    return storefront, order, sale


@pytest.mark.parametrize(
    ("provider", "fallback"),
    [
        ("manual_transfer", "Use bank transfer and validate payment manually."),
        ("cod", "Paga al recibir tu pedido en la entrega."),
    ],
)
def test_manual_payment_instructions_preserve_defaults_and_override(provider, fallback):
    default = prepare_local_payment_flow(provider, {}, None, None, None, "")
    assert default == (None, fallback)
    assert prepare_local_payment_flow(provider, {"instructions": "Instrucción"}, None, None, None, "") == (
        None, "Instrucción"
    )


def test_whatsapp_flow_normalizes_number_and_encodes_order_message():
    storefront, order, sale = _whatsapp_inputs()
    url, instructions = prepare_local_payment_flow(
        "whatsapp", {"whatsapp_number": "+57 (300) 123-4567"}, storefront, order, sale, "WhatsApp"
    )
    assert url.startswith("https://wa.me/573001234567?")
    message = parse_qs(urlsplit(url).query)["text"][0]
    assert "Hola, quiero confirmar mi compra en Tienda." in message
    assert "*Total: COP $10.000*" in message
    assert instructions == "Te llevaremos a WhatsApp para confirmar tu pedido."


def test_whatsapp_flow_rejects_invalid_number_and_unknown_provider():
    storefront, order, sale = _whatsapp_inputs()
    with pytest.raises(PaymentFlowError, match="valid number"):
        prepare_local_payment_flow("whatsapp", {"whatsapp_number": "123"}, storefront, order, sale, "")
    with pytest.raises(PaymentFlowError, match="Unsupported local payment provider"):
        prepare_local_payment_flow("other", {}, storefront, order, sale, "")


@pytest.mark.parametrize("provider", ["payu", "mercadopago", "addi"])
def test_provider_sandbox_fallback_preserves_return_url_and_instructions(provider):
    fallback, instructions = build_sandbox_checkout_fallback(provider, None, "https://shop.test/")
    assert fallback == "https://shop.test/checkout/success"
    assert instructions.startswith("Simulación ")
    assert build_sandbox_checkout_fallback(provider, "https://return.test", "https://shop.test") == (
        "https://return.test", instructions
    )
