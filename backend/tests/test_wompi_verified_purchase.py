import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.storefront import read_public_payment_status


def test_wompi_status_returns_only_linked_order_data():
    async def run():
        sale = SimpleNamespace(id=uuid4(), total=125, company_id=uuid4())
        order = SimpleNamespace(sale=sale, currency="COP", payment_status="pending")
        result = SimpleNamespace(scalars=lambda: SimpleNamespace(first=lambda: order))
        db = SimpleNamespace(execute=AsyncMock(return_value=result))
        storefront = SimpleNamespace(id=uuid4(), currency="COP")
        response = SimpleNamespace(status_code=200, json=lambda: {"data": {
            "status": "APPROVED", "reference": str(sale.id), "amount_in_cents": 12500, "currency": "COP"
        }})
        with patch("app.api.v1.endpoints.storefront._get_public_storefront_by_id", new=AsyncMock(return_value=storefront)), \
             patch("app.api.v1.endpoints.storefront._get_enabled_gateway_for_storefront", new=AsyncMock(return_value=SimpleNamespace(is_sandbox=True))), \
             patch("app.api.v1.endpoints.storefront.requests.get", return_value=response), \
             patch("app.api.v1.endpoints.storefront._apply_gateway_payment_status", new=AsyncMock(return_value="approved")) as apply:
            verified = await read_public_payment_status(storefront.id, "wompi", "transaction", db)
            assert verified.order_id == sale.id and verified.order_total == 125 and verified.order_currency == "COP"
            apply.assert_awaited_once_with(db, order, "wompi", "APPROVED", "transaction", source="status_api")
            result.scalars = lambda: SimpleNamespace(first=lambda: None)
            unrelated = await read_public_payment_status(storefront.id, "wompi", "transaction", db)
            assert unrelated.order_id is None and unrelated.order_total is None
            assert apply.await_count == 1
            response.json = lambda: {"data": {"status": "APPROVED", "reference": str(sale.id), "amount_in_cents": 1}}
            result.scalars = lambda: SimpleNamespace(first=lambda: order)
            with pytest.raises(HTTPException) as error:
                await read_public_payment_status(storefront.id, "wompi", "transaction", db)
            assert error.value.status_code == 400
            assert apply.await_count == 1
            response.json = lambda: {"data": {"status": "APPROVED", "reference": str(sale.id),
                                               "amount_in_cents": 12500, "currency": "USD"}}
            with pytest.raises(HTTPException) as error:
                await read_public_payment_status(storefront.id, "wompi", "transaction", db)
            assert error.value.status_code == 400
            assert apply.await_count == 1
    asyncio.run(run())
def test_wompi_status_rejects_invalid_ids_and_provider_failures():
    import requests

    async def run():
        store = SimpleNamespace(id=uuid4())
        with patch("app.api.v1.endpoints.storefront._get_public_storefront_by_id", new=AsyncMock(return_value=store)), \
             patch("app.api.v1.endpoints.storefront._get_enabled_gateway_for_storefront", new=AsyncMock(return_value=SimpleNamespace(is_sandbox=True))), \
             patch("app.api.v1.endpoints.storefront.requests.get", side_effect=requests.Timeout()) as provider:
            with pytest.raises(HTTPException) as invalid:
                await read_public_payment_status(store.id, "wompi", "../other", None)
            assert invalid.value.status_code == 400
            provider.assert_not_called()
            with pytest.raises(HTTPException) as timeout:
                await read_public_payment_status(store.id, "wompi", "transaction", None)
            assert timeout.value.status_code == 502
    asyncio.run(run())
