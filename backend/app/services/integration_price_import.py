"""Apply imported prices without replacing established local values."""

from __future__ import annotations

from typing import Any


def seed_product_prices(
    product: Any,
    *,
    external_price: float | None,
    external_cost: float | None,
    was_created: bool,
) -> None:
    if external_price is not None and (was_created or product.price in (None, 0)):
        product.price = external_price
    if external_cost is not None and (was_created or product.cost in (None, 0)):
        product.cost = external_cost


def seed_variant_prices(
    variant: Any,
    product: Any,
    *,
    external_price: float | None,
    external_cost: float | None,
    variant_was_created: bool,
    product_external_price: float | None,
    product_external_cost: float | None,
) -> None:
    if external_price is not None and (variant_was_created or variant.price in (None, 0)):
        variant.price = external_price
        if product_external_price is None and product.price in (None, 0):
            product.price = external_price
        variant.price_extra = external_price - float(product.price or 0)
    if external_cost is not None and (variant_was_created or variant.cost in (None, 0)):
        variant.cost = external_cost
        if product_external_cost is None and product.cost in (None, 0):
            product.cost = external_cost
        variant.cost_extra = external_cost - float(product.cost or 0)
