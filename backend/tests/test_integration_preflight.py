from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
import uuid

import pytest

from app.services.integration_preflight import preflight_source


def _rows(values):
    result = Mock()
    result.scalars.return_value.all.return_value = values
    return result


@pytest.mark.asyncio
async def test_preflight_reports_same_company_sku_linked_by_another_source():
    source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4(), configuration={})
    db = SimpleNamespace(execute=AsyncMock(side_effect=[_rows([]), _rows(["SKU-42"])]))

    result = await preflight_source(
        db,
        source,
        validate_source=lambda _source: None,
        preflight_auth=lambda _source: (True, "ok"),
        endpoint_config=lambda _source, entity: {"path": "/products"} if entity == "products" else {},
        pagination_config=lambda _endpoint: {},
        cursor_config=lambda _config: {},
        incremental_config=lambda _endpoint: {},
        inventory_batch_config=lambda _endpoint: None,
        webhook_config=lambda _source: {"enabled": False},
        webhook_secret=lambda _source: None,
        preview_source=lambda _source: _preview(),
        resolve_inventory_location=lambda *_args: None,
    )

    assert result["catalog"]["conflict_count"] == 1
    conflict = next(check for check in result["checks"] if check["code"] == "catalog_identity_conflicts")
    assert conflict["ok"] is False
    assert conflict["severity"] == "warning"
    assert "homologación explícita" in conflict["message"]
    conflict_query = str(db.execute.await_args_list[1].args[0])
    assert "integration_sources.company_id" in conflict_query
    assert "integration_record_links.source_id !=" in conflict_query


async def _preview():
    return {
        "products": {
            "available": True,
            "received_count": 1,
            "mapped": [{"external_id": "42", "name": "Producto", "sku": "SKU-42"}],
        },
        "inventory": None,
        "errors": [],
    }
