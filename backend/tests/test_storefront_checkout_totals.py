import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

from app.services.storefront_checkout_totals import _resolve_public_checkout_adjustments, _calculate_checkout_tax
from app.services.storefront_shipping import ShippingCalculation


def test_free_shipping_promotion_preserves_shipping_details():
    store = SimpleNamespace(id="store", checkout_settings={"tax_rate": 19})
    payload = SimpleNamespace(discount_amount=0, shipping_amount=0, coupon_code=None)
    promotion = SimpleNamespace(target_type="SHIPPING")
    shipping = ShippingCalculation(shipping=12, total_weight=2)
    with (
        patch("app.services.storefront_checkout_totals.load_storefront_order_promotion", new=AsyncMock(return_value=None)),
        patch("app.services.storefront_checkout_totals.load_storefront_shipping_promotion", new=AsyncMock(return_value=promotion)),
        patch("app.services.storefront_checkout_totals.meets_minimum_requirement", return_value=True),
        patch("app.services.storefront_checkout_totals.calculate_shipping", new=AsyncMock(return_value=shipping)),
    ):
        discount, result = asyncio.run(_resolve_public_checkout_adjustments(
            None, store, payload, 100, [SimpleNamespace(quantity=1)]
        ))
    assert discount == 0 and result.shipping == 0 and result.total_weight == 2
    assert shipping.shipping == 12
    assert _calculate_checkout_tax(store, 100, discount, result.shipping) == 19
