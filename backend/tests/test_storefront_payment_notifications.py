from types import SimpleNamespace

import pytest

from app.services.storefront_notifications import build_payment_status_email, build_shipping_quote_email


@pytest.mark.parametrize(
    ("status", "title"),
    [
        ("approved", "Pago confirmado"),
        ("approved_stock_unavailable", "Pago recibido; pedido en revisión"),
        ("declined", "No pudimos confirmar el pago"),
    ],
)
def test_payment_status_email_covers_customer_outcomes_and_escapes_input(status, title):
    order = SimpleNamespace(
        storefront=SimpleNamespace(name="<Tienda>"),
        sale=SimpleNamespace(id="abc123-rest", total=1250.5),
        payment_status=status,
        customer_name="<Ana & Luis>",
        currency="COP",
    )
    subject, html = build_payment_status_email(order)
    assert title in subject
    assert "Pedido #ABC123" in subject
    assert "&lt;Ana &amp; Luis&gt;" in html
    assert "1,250.50" in html


def test_shipping_quote_email_escapes_customer_and_link():
    order = SimpleNamespace(
        storefront=SimpleNamespace(name="Tienda"),
        sale=SimpleNamespace(id="abc123-rest", shipping_cost=2500, total=12500),
        customer_name="<Ana>",
        currency="COP",
    )
    subject, html = build_shipping_quote_email(order, "https://shop.test/pay?a=1&b=2\" onclick=\"bad")
    assert "Envío cotizado" in subject
    assert "&lt;Ana&gt;" in html
    assert '&amp;b=2&quot;' in html
    assert "onclick=\"bad" not in html
    assert "Este enlace estará disponible durante 7 días." in html
