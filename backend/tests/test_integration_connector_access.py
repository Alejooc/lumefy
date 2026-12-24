from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.services.integration_connector_access import connector_access_allowed


@pytest.mark.asyncio
async def test_connector_requires_matching_active_tenant_install():
    db = SimpleNamespace(scalar=AsyncMock(return_value=None))
    source = SimpleNamespace(provider_key="eleganthome", app_install_id=None, company_id=uuid4())
    assert not await connector_access_allowed(db, source)
    source.app_install_id = uuid4()
    assert not await connector_access_allowed(db, source)
    query = str(db.scalar.await_args.args[0].compile(compile_kwargs={"literal_binds": True}))
    assert str(source.company_id).replace("-", "") in query.replace("-", "")
    assert "eleganthome" in query and "is_enabled" in query and "is_active" in query
    db.scalar.return_value = source.app_install_id
    assert await connector_access_allowed(db, source)
    source.provider_key = "custom_rest"
    source.app_install_id = None
    assert await connector_access_allowed(db, source)
    source.provider_key = "unknown"
    assert not await connector_access_allowed(db, source)
