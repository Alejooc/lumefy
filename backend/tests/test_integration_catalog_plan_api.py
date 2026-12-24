from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
import uuid

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.integrations import (
    catalog_homologation_candidates,
    confirm_catalog_plan,
    preview_catalog_plan,
)
from app.schemas.integration import IntegrationCatalogPlanConfirm
from app.services.integration_sync_queue import configuration_fingerprint


@pytest.mark.asyncio
async def test_plan_preview_uses_company_scoped_source_and_read_only_service():
    company_id = uuid.uuid4()
    source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
    db = SimpleNamespace()
    user = SimpleNamespace(company_id=company_id)
    expected = {"counts": {"create": 1}}

    with (
        patch("app.api.v1.endpoints.integrations._get_source", new=AsyncMock(return_value=source)) as get_source,
        patch("app.api.v1.endpoints.integrations.simulate_catalog_plan", new=AsyncMock(return_value=expected)) as simulate,
    ):
        result = await preview_catalog_plan(source.id, db, user)

    assert result == expected
    get_source.assert_awaited_once_with(db, source.id, company_id)
    simulate.assert_awaited_once_with(db, source)


@pytest.mark.asyncio
async def test_confirm_rejects_a_plan_when_configuration_changed():
    company_id = uuid.uuid4()
    source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, configuration={"field_map": {"product.name": "current"}}, is_active=True)
    user = SimpleNamespace(company_id=company_id)
    payload = IntegrationCatalogPlanConfirm(configuration_fingerprint=configuration_fingerprint({"field_map": {"product.name": "reviewed"}}))

    with (
        patch("app.api.v1.endpoints.integrations._get_source", new=AsyncMock(return_value=source)),
        patch("app.api.v1.endpoints.integrations._enqueue_manual_sync", new=AsyncMock()) as enqueue,
    ):
        with pytest.raises(HTTPException) as error:
            await confirm_catalog_plan(source.id, payload, SimpleNamespace(), user)

    assert error.value.status_code == 409
    enqueue.assert_not_awaited()


@pytest.mark.asyncio
async def test_confirm_queues_only_the_unchanged_reviewed_configuration():
    company_id = uuid.uuid4()
    source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, configuration={"field_map": {"product.name": "reviewed"}}, is_active=True)
    user = SimpleNamespace(company_id=company_id)
    fingerprint = configuration_fingerprint(source.configuration)
    payload = IntegrationCatalogPlanConfirm(configuration_fingerprint=fingerprint)
    queued_run = SimpleNamespace(id=uuid.uuid4())

    with (
        patch("app.api.v1.endpoints.integrations._get_source", new=AsyncMock(return_value=source)),
        patch("app.api.v1.endpoints.integrations._enqueue_manual_sync", new=AsyncMock(return_value=queued_run)) as enqueue,
    ):
        result = await confirm_catalog_plan(source.id, payload, SimpleNamespace(), user)

    assert result is queued_run
    enqueue.assert_awaited_once_with(enqueue.await_args.args[0], source, user, "CATALOG")


@pytest.mark.asyncio
async def test_homologation_search_is_company_scoped_and_returns_minimal_product_fields():
    company_id = uuid.uuid4()
    source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
    product_id = uuid.uuid4()
    query_result = SimpleNamespace(all=lambda: [(product_id, "Producto local", "SKU-L")])
    db = SimpleNamespace(execute=AsyncMock(return_value=query_result))
    user = SimpleNamespace(company_id=company_id)

    with patch(
        "app.api.v1.endpoints.integrations._get_source", new=AsyncMock(return_value=source)
    ) as get_source:
        result = await catalog_homologation_candidates(source.id, "SKU", db, user)

    assert result == [{"id": product_id, "name": "Producto local", "sku": "SKU-L"}]
    get_source.assert_awaited_once_with(db, source.id, company_id)
    assert "products.company_id" in str(db.execute.await_args.args[0])
