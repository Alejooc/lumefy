import asyncio
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.services.integration_connectors import get_connector, list_connectors
from app.api.v1.endpoints.integrations import _require_provider_install


def test_connector_contract_is_versioned_and_distinguishes_manual_rest_from_app_install():
    contract = {item["provider_key"]: item for item in list_connectors()}
    assert contract["custom_rest"]["version"]
    assert "catalog.read" in contract["custom_rest"]["capabilities"]
    assert {"catalog", "inventory", "orders"}.issubset(set(contract["custom_rest"]["entities"]))
    assert contract["custom_rest"]["endpoint_templates"]["catalog"] == "/products"
    assert "cursor" in contract["custom_rest"]["pagination_modes"]
    assert contract["custom_rest"]["limits"]["page_size_max"] == 500
    assert "pagination_mode" in contract["custom_rest"]["configuration_schema"]
    assert "order.updated" in contract["custom_rest"]["webhook_events"]
    assert contract["custom_rest"]["app_slug"] is None
    assert contract["eleganthome"]["app_slug"] == "eleganthome"
    assert get_connector("unknown") is None


def test_generic_connector_needs_no_install_and_eleganthome_requires_company_install():
    async def exercise():
        db = AsyncMock()
        company_id = uuid4()
        assert await _require_provider_install(db, company_id, "custom_rest") is None
        db.assert_not_called()
        with patch("app.api.v1.endpoints.integrations._active_app_install", new=AsyncMock(return_value=None)):
            with pytest.raises(HTTPException) as missing:
                await _require_provider_install(db, company_id, "eleganthome")
            assert missing.value.status_code == 403
        install = SimpleNamespace(id=uuid4())
        with patch("app.api.v1.endpoints.integrations._active_app_install", new=AsyncMock(return_value=install)):
            assert await _require_provider_install(db, company_id, "eleganthome") is install

    asyncio.run(exercise())
