from datetime import datetime
from types import SimpleNamespace
from unittest.mock import AsyncMock
import uuid

import pytest

from app.services.app_lifecycle import pause_app_connections, revoke_install_credentials


class _ScalarResult:
    def __init__(self, rows):
        self.rows = rows

    def all(self):
        return self.rows


@pytest.mark.asyncio
async def test_uninstall_pauses_only_attached_company_sources_and_cancels_queued_runs():
    source = SimpleNamespace(
        id=uuid.uuid4(), is_active=True, status="ACTIVE", next_inventory_sync_at=datetime(2027, 1, 1)
    )
    other_source = SimpleNamespace(
        id=uuid.uuid4(), is_active=True, status="ACTIVE", next_inventory_sync_at=datetime(2027, 1, 1)
    )
    run = SimpleNamespace(status="QUEUED", finished_at=None, error_message=None, details={"items": 2})
    db = SimpleNamespace(scalars=AsyncMock(side_effect=[_ScalarResult([source]), _ScalarResult([run])]))

    source_count, run_count = await pause_app_connections(
        db, app_install_id=uuid.uuid4(), company_id=uuid.uuid4(), now=datetime(2026, 12, 24)
    )

    assert (source_count, run_count) == (1, 1)
    assert (source.is_active, source.status, source.next_inventory_sync_at) == (False, "PAUSED", None)
    assert run.status == "CANCELLED"
    assert run.finished_at == datetime(2026, 12, 24)
    assert "desinstaló" in run.error_message
    assert run.details["items"] == 2
    assert run.details["progress"]["stage"] == "CANCELLED"
    assert (other_source.is_active, other_source.status) == (True, "ACTIVE")


def test_uninstall_revokes_external_credentials_but_preserves_install_record():
    install = SimpleNamespace(
        is_enabled=False,
        api_key_prefix="lum_live",
        api_key_hash="api-hash",
        oauth_client_id="client-id",
        oauth_client_secret_hash="client-hash",
        webhook_secret="hook-secret",
        settings={"merchant_setting": "keep"},
    )

    revoke_install_credentials(install)

    assert install.is_enabled is False
    assert install.api_key_prefix is None
    assert install.api_key_hash is None
    assert install.oauth_client_id is None
    assert install.oauth_client_secret_hash is None
    assert install.webhook_secret is None
    assert install.settings == {"merchant_setting": "keep"}
