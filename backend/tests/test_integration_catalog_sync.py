from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

import pytest

from app.services.integration_service import _sync_products


@pytest.mark.asyncio
async def test_catalog_batch_reuses_product_services_and_accumulates_outputs():
    items = [{"external_id": "one"}, {"external_id": "two"}]
    source = SimpleNamespace(configuration={"collections": {"variants_path": "variants"}})
    run = SimpleNamespace(products_processed=0, products_created=0, products_updated=0)
    progress = []
    calls = []

    async def report_batch(callback, current_run, **details):
        progress.append(details)

    async def sync_product(db, current_source, current_run, item, mapping, products, **services):
        calls.append(services)
        product = SimpleNamespace(id=uuid4(), source_id=item["external_id"])
        products[item["external_id"]] = product
        variant = SimpleNamespace(id=uuid4())
        embedded = {"product": product, "quantity": 4}
        return {item["external_id"]: variant}, [embedded]

    with (
        patch("app.services.integration_service._fetch_entity", new=AsyncMock(return_value=items)),
        patch("app.services.integration_service._field_map", return_value={"sku": "code"}),
        patch("app.services.integration_service._report_batch_progress", new=report_batch),
        patch("app.services.integration_service._sync_catalog_product", new=sync_product),
    ):
        products, variants, embedded = await _sync_products(Mock(), source, run)

    assert run.products_processed == 2
    assert set(products) == {"one", "two"}
    assert set(variants) == {"one", "two"}
    assert [row["product"].source_id for row in embedded] == ["one", "two"]
    assert calls[0]["variants_path"] == "variants"
    assert calls[0]["variants_prefix"] == "variants[]"
    assert calls[0]["sync_product_values"] is calls[1]["sync_product_values"]
    assert calls[0]["sync_variants"] is calls[1]["sync_variants"]
    assert [step["current"] for step in progress] == [0, 1, 2]
    assert all(step["total"] == 2 for step in progress)


@pytest.mark.asyncio
async def test_empty_catalog_reports_zero_progress_without_syncing_products():
    source = SimpleNamespace(configuration={})
    run = SimpleNamespace(products_processed=0, products_created=0, products_updated=0)
    report_batch = AsyncMock()
    sync_product = AsyncMock()

    with (
        patch("app.services.integration_service._fetch_entity", new=AsyncMock(return_value=[])),
        patch("app.services.integration_service._field_map", return_value={}),
        patch("app.services.integration_service._report_batch_progress", new=report_batch),
        patch("app.services.integration_service._sync_catalog_product", new=sync_product),
    ):
        result = await _sync_products(Mock(), source, run)

    assert result == ({}, {}, [])
    assert run.products_processed == 0
    sync_product.assert_not_awaited()
    report_batch.assert_awaited_once()
    assert report_batch.await_args.kwargs["total"] == 0
