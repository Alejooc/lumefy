from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4
from unittest.mock import patch

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.products import product_pricing_sources
from app.services.pricing import PriceListContext


@pytest.mark.asyncio
async def test_pricing_sources_distinguishes_margin_markup_and_currency():
    company, product = uuid4(), uuid4()
    stock, sources, publications = Mock(), Mock(), Mock()
    stock.all.return_value = [(None, 2, 120), (uuid4(), 1, 90)]
    sources.all.return_value = [(SimpleNamespace(variant_id=None, external_cost=55, external_price=90,
                                                  currency="USD", synced_at=None), "Fuente QA", None)]
    publications.all.return_value = [(SimpleNamespace(is_published=True, price_override=110), "Tienda QA", "COP", None)]
    db = SimpleNamespace(scalar=AsyncMock(side_effect=[SimpleNamespace(price=100), "COP"]),
                         execute=AsyncMock(side_effect=[stock, sources, publications]))
    result = await product_pricing_sources(product, db, SimpleNamespace(company_id=company))
    assert result["average_cost"] == 70
    assert result["margin_on_sale"] == 30
    assert result["markup_on_cost"] == pytest.approx(30 / 70 * 100)
    assert result["sources"][0]["currency"] == "USD"
    assert result["publications"][0]["base_or_override"] == 110
    for call in [*db.scalar.await_args_list, *db.execute.await_args_list]:
        assert "company_id" in str(call.args[0]) or "companies.id" in str(call.args[0])


@pytest.mark.asyncio
async def test_pricing_sources_rejects_other_company_product():
    db = SimpleNamespace(scalar=AsyncMock(return_value=None), execute=AsyncMock())
    with pytest.raises(HTTPException) as error:
        await product_pricing_sources(uuid4(), db, SimpleNamespace(company_id=uuid4()))
    assert error.value.status_code == 404
    db.execute.assert_not_awaited()


@pytest.mark.asyncio
async def test_published_regular_price_uses_store_price_list():
    company, product_id, list_id = uuid4(), uuid4(), uuid4()
    stock, sources, publications = Mock(), Mock(), Mock()
    stock.all.return_value = []
    sources.all.return_value = []
    publications.all.return_value = [(SimpleNamespace(is_published=True, price_override=None), "Tienda", "COP", list_id)]
    db = SimpleNamespace(scalar=AsyncMock(side_effect=[SimpleNamespace(id=product_id, price=100), "COP"]),
                         execute=AsyncMock(side_effect=[stock, sources, publications]))
    context = PriceListContext(price_list=SimpleNamespace(source_id=None, rounding_step=0), items={(product_id, None): 125})
    with patch("app.api.v1.endpoints.products.load_price_list_context", new=AsyncMock(return_value=context)) as load:
        result = await product_pricing_sources(product_id, db, SimpleNamespace(company_id=company))
    assert result["publications"][0]["base_or_override"] == 125
    load.assert_awaited_once_with(db, list_id, [product_id], company)
