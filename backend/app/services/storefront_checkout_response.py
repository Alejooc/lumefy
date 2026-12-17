"""Shape the public order response after a storefront checkout succeeds."""

from __future__ import annotations

from typing import Any

from app.models.sale import SaleStatus
from app.schemas import storefront as schemas
from app.services.storefront_purchase_receipts import create_purchase_tracking_token


def build_checkout_order_response(
    storefront: Any,
    sale: Any,
    payment_provider: str,
    payment_status: str = "pending",
) -> schemas.PublicCheckoutCreateOrderResponse:
    order = sale.__dict__.get("storefront_order")
    status = sale.status.value if isinstance(sale.status, SaleStatus) else sale.status
    return schemas.PublicCheckoutCreateOrderResponse(
        purchase_tracking_token=create_purchase_tracking_token(storefront.id, sale.id),
        order_id=sale.id,
        order_code=str(sale.id).split("-")[0].upper(),
        status=str(status),
        currency=storefront.currency,
        subtotal=float(sale.subtotal or 0.0),
        discount=float(sale.discount or 0.0),
        shipping=float(sale.shipping_cost or 0.0),
        tax=float(sale.tax or 0.0),
        total=float(sale.total or 0.0),
        payment_provider=payment_provider,
        payment_status=payment_status,
        shipping_method_id=getattr(order, "shipping_method_id", None),
        shipping_method_name=getattr(order, "shipping_method_name", None),
        shipping_quote_required=bool(getattr(order, "shipping_quote_required", False)),
    )
