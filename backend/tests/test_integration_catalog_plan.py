from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
import uuid

import pytest

from app.services.integration_catalog_plan import build_catalog_plan
from app.services.integration_field_map import mapped_value


@pytest.mark.asyncio
async def test_duplicate_sku_with_different_ids_is_never_homologated():
    db = SimpleNamespace(execute=AsyncMock(return_value=_rows([])))
    source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
    plan = await build_catalog_plan(db, source, [
        {"id": "a", "name": "Uno", "sku": "REP"},
        {"id": "b", "name": "Dos", "sku": "REP"},
    ], {}, mapped=mapped_value, complete_snapshot=False)
    assert plan["counts"]["conflict"] == 2
    assert plan["counts"]["create"] == 0
    assert all(not item["homologation_allowed"] for item in plan["conflicts"])


def _rows(values):
    result = Mock()
    result.scalars.return_value.all.return_value = values
    return result


@pytest.mark.asyncio
async def test_catalog_plan_classifies_rows_and_never_detaches_missing_links():
    local_product_id = uuid.uuid4()
    old_rows = [
        SimpleNamespace(external_id="keep", local_product_id=local_product_id,
                        external_sku="S-KEEP", raw_payload={"id": "keep", "name": "Igual", "sku": "S-KEEP"}),
        SimpleNamespace(external_id="update", local_product_id=uuid.uuid4(),
                        external_sku="S-UPDATE", raw_payload={"id": "update", "name": "Antes", "sku": "S-UPDATE"}),
        SimpleNamespace(external_id="missing", local_product_id=uuid.uuid4(),
                        external_sku="S-MISSING", raw_payload={}),
    ]
    cross_source = [
        SimpleNamespace(external_id="same-sku", local_product_id=uuid.uuid4(), external_sku="S-COLLIDE")
    ]
    db = SimpleNamespace(execute=AsyncMock(side_effect=[_rows(old_rows), _rows(cross_source)]))
    source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
    rows = [
        {"id": "keep", "name": "Igual", "sku": "S-KEEP"},
        {"id": "update", "name": "Ahora", "sku": "S-UPDATE"},
        {"id": "new", "name": "Nuevo", "sku": "S-NEW"},
        {"id": "conflict", "name": "Colisión", "sku": "S-COLLIDE"},
        {"id": "duplicate", "name": "Uno", "sku": "S-DUP"},
        {"id": "duplicate", "name": "Dos", "sku": "S-DUP"},
        {"id": "invalid", "sku": "S-INVALID"},
    ]

    plan = await build_catalog_plan(
        db, source, rows, {}, mapped=mapped_value, complete_snapshot=True
    )

    assert plan["counts"] == {
        "create": 1, "update": 1, "keep": 1, "conflict": 3, "invalid": 1, "explicit_removal": 0
    }
    assert plan["not_returned_count"] == 1
    assert plan["not_returned_external_ids"] == ["missing"]
    assert plan["detached_count"] == 0
    duplicate_conflict = next(item for item in plan["conflicts"] if item["reason"].startswith("ID externo duplicado"))
    sku_conflict = next(item for item in plan["conflicts"] if item["reason"].startswith("SKU ya vinculado"))
    assert duplicate_conflict["homologation_allowed"] is False
    assert sku_conflict["homologation_allowed"] is True
    assert sku_conflict["sku"] == "S-COLLIDE"
    assert db.execute.await_count == 2


@pytest.mark.asyncio
async def test_plan_distinguishes_omitted_absent_null_excluded_and_explicit_removal():
    db = SimpleNamespace(execute=AsyncMock(return_value=_rows([])))
    source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
    plan = await build_catalog_plan(
        db,
        source,
        [
            {"id": "p1", "name": None},
            {"id": "p2", "name": "Producto"},
            {"id": "p3", "name": "Retirado", "deleted": True},
            {"id": "p4"},
        ],
        {
            "product.external_id": "id",
            "product.name": "name",
            "product.sku": {"path": "sku", "enabled": False},
            "product.price": "price",
        },
        mapped=mapped_value,
        complete_snapshot=False,
    )

    assert plan["counts"]["explicit_removal"] == 1
    assert plan["counts"]["create"] == 1
    assert plan["counts"]["invalid"] == 2
    assert plan["field_states"]["product.name"]["null"] == 1
    assert plan["field_states"]["product.name"]["absent"] == 1
    assert plan["field_states"]["product.name"]["value"] == 2
    assert plan["field_states"]["product.sku"]["excluded"] == 4
    assert plan["field_states"]["product.description"]["omitted"] == 4
    assert plan["field_states"]["product.price"]["absent"] == 4
    assert plan["detached_count"] == 0


@pytest.mark.asyncio
async def test_simulation_disables_incremental_on_a_copy_and_returns_review_fingerprint():
    from app.services.integration_service import simulate_catalog_plan

    config = {
        "endpoints": {"products": {"path": "/products", "incremental": {"enabled": True}}},
        "field_map": {"product.name": "name"},
    }
    source = SimpleNamespace(
        id=uuid.uuid4(), company_id=uuid.uuid4(), provider_key="custom_rest",
        source_type="REST", base_url="https://provider.example.test", auth_type="none",
        credentials={}, configuration=config,
    )
    with (
        patch("app.services.integration_service.validate_source"),
        patch("app.services.integration_service._fetch_entity", new=AsyncMock(return_value=[])) as fetch,
        patch("app.services.integration_service.build_catalog_plan", new=AsyncMock(return_value={"counts": {}})),
    ):
        plan = await simulate_catalog_plan(SimpleNamespace(), source)

    simulation_source = fetch.await_args.args[0]
    assert "incremental" not in simulation_source.configuration["endpoints"]["products"]
    assert source.configuration["endpoints"]["products"]["incremental"]["enabled"] is True
    assert plan["configuration_fingerprint"]


@pytest.mark.asyncio
async def test_simulation_fetches_every_configured_page_without_mutating_source_or_database():
    from urllib.parse import parse_qs, urlsplit
    from app.services.integration_service import simulate_catalog_plan

    company_id = uuid.uuid4()
    source = SimpleNamespace(
        id=uuid.uuid4(), company_id=company_id, provider_key="custom_rest",
        source_type="REST", base_url="https://provider.example.test", auth_type="none",
        credentials={},
        configuration={
            "catalog_snapshot_complete": True,
            "endpoints": {"products": {
                "path": "/products", "data_path": "data",
                "pagination": {"enabled": True, "type": "page", "per_page": 2, "max_pages": 5},
                "incremental": {"enabled": True, "query_param": "updated_since"},
            }},
        },
    )
    empty = _rows([])
    db = SimpleNamespace(execute=AsyncMock(side_effect=[empty, _rows([])]))
    requested_pages = []

    async def request_json(url, _headers):
        page = int(parse_qs(urlsplit(url).query)["page"][0])
        requested_pages.append(page)
        data = [
            {"id": "p1", "name": "Producto 1", "sku": "S-1"},
            {"id": "p2", "name": "Producto 2", "sku": "S-2"},
        ] if page == 1 else [{"id": "p3", "name": "Producto 3", "sku": "S-3"}]
        return 200, {"data": data}

    with (
        patch("app.services.integration_service.validate_source"),
        patch("app.services.integration_service._validate_outbound_url"),
        patch("app.services.integration_service._request_json", new=request_json),
    ):
        plan = await simulate_catalog_plan(db, source)

    assert requested_pages == [1, 2]
    assert plan["received_count"] == 3
    assert plan["counts"]["create"] == 3
    assert plan["snapshot_complete"] is True
    assert source.configuration["endpoints"]["products"]["incremental"]["enabled"] is True
    assert db.execute.await_count == 2
