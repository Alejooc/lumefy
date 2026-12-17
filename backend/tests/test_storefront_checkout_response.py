from types import SimpleNamespace
from uuid import uuid4

from app.models.sale import SaleStatus
from app.services.storefront_checkout_response import build_checkout_order_response
from app.services.storefront_purchase_receipts import verify_purchase_tracking_token


def test_checkout_response_preserves_payment_shipping_and_scoped_receipt():
    storefront_id = uuid4()
    sale_id = uuid4()
    method_id = uuid4()
    storefront = SimpleNamespace(id=storefront_id, currency="COP")
    sale = SimpleNamespace(
        id=sale_id,
        status=SaleStatus.CONFIRMED,
        subtotal=12000,
        discount=500,
        shipping_cost=3000,
        tax=0,
        total=14500,
        storefront_order=SimpleNamespace(
            shipping_method_id=method_id,
            shipping_method_name="Entrega estándar",
            shipping_quote_required=True,
        ),
    )

    response = build_checkout_order_response(
        storefront, sale, "WOMPI", payment_status="shipping_quote_required"
    )

    assert response.order_id == sale_id
    assert response.order_code == str(sale_id).split("-")[0].upper()
    assert response.status == "CONFIRMED"
    assert response.currency == "COP"
    assert (response.subtotal, response.discount, response.shipping, response.tax, response.total) == (12000, 500, 3000, 0, 14500)
    assert response.payment_provider == "WOMPI"
    assert response.payment_status == "shipping_quote_required"
    assert response.shipping_method_id == method_id
    assert response.shipping_method_name == "Entrega estándar"
    assert response.shipping_quote_required is True
    assert verify_purchase_tracking_token(response.purchase_tracking_token, storefront_id) == sale_id
