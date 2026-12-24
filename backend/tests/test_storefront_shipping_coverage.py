"""Shipping quotes use matching destinations and server-owned rates."""
import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.services.storefront_shipping import calculate_shipping


def test_pickup_flat_and_uncovered_destinations():
    store = SimpleNamespace(id=uuid4(), checkout_settings={})
    method = SimpleNamespace(id=uuid4(), method_type="pickup")
    rule = SimpleNamespace(country_code="CO", payment_provider=None, min_subtotal=None, max_subtotal=None,
                           min_weight=None, max_weight=None, destination_type="city", city_code="11001",
                           city_name=None, state_code=None, state_name=None, charge_type="flat", amount=4500)

    def calculate(address, allow_missing=True):
        def result(items):
            return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: items))
        db = SimpleNamespace(execute=AsyncMock(side_effect=[result([method]), result([rule])]))
        return asyncio.run(calculate_shipping(db, store, [], 10000, address=address,
                                              method_id=method.id, allow_missing_destination=allow_missing))

    address = SimpleNamespace(country="CO", city_code="11001", city=None, state=None, state_code=None)
    quote = calculate(address)
    assert quote.shipping == 4500 and quote.method is method and not quote.requires_destination
    address.city_code = "05001"
    with pytest.raises(HTTPException):
        calculate(address)
    address.city_code = None
    assert calculate(address).requires_destination
    with pytest.raises(HTTPException):
        calculate(address, False)
