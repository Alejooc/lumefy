from datetime import datetime
from types import SimpleNamespace

import pytest

from app.services.integration_run_state import complete_sync_run, fail_missing_source_run, fail_sync_run


def _progress(run, *, stage, message):
    return {"stage": stage, "message": message, "items_failed": run.items_failed}


def test_fail_missing_source_run_preserves_existing_details():
    now = datetime(2026, 12, 16)
    run = SimpleNamespace(status="PENDING", error_message=None, details={"kept": True})

    fail_missing_source_run(run, finished_at=now)

    assert run.status == "FAILED"
    assert run.finished_at == now
    assert run.error_message == "El origen de datos ya no existe."
    assert run.details == {"kept": True}


@pytest.mark.parametrize(
    ("sync_type", "items_failed", "status", "catalog", "inventory"),
    [("CATALOG", 0, "SUCCESS", True, False), ("INVENTORY", 0, "SUCCESS", False, True),
     ("FULL", 0, "SUCCESS", True, True), ("FULL", 2, "PARTIAL", True, True),
     ("ORDERS", 0, "SUCCESS", False, False)],
)
def test_complete_sync_run_updates_only_relevant_watermarks(sync_type, items_failed, status, catalog, inventory):
    now = datetime(2026, 12, 16)
    run = SimpleNamespace(sync_type=sync_type, items_failed=items_failed, details={"kept": True})
    source = SimpleNamespace(
        last_error="old error", last_catalog_synced_at=None, last_inventory_synced_at=None
    )
    complete_sync_run(run, source, finished_at=now, build_terminal_progress=_progress)
    assert run.status == status and run.finished_at == now
    assert run.details["kept"] is True and run.details["progress"]["stage"] == "COMPLETED"
    assert source.status == "CONNECTED" and source.last_synced_at == now
    assert source.last_sync_status == status and source.last_error is None
    assert (source.last_catalog_synced_at == now) is catalog
    assert (source.last_inventory_synced_at == now) is inventory


def test_fail_sync_run_truncates_error_and_preserves_details():
    now = datetime(2026, 12, 16)
    run = SimpleNamespace(items_failed=1, details={"kept": True})
    source = SimpleNamespace()
    error = fail_sync_run(run, source, RuntimeError("x" * 2100), finished_at=now, build_terminal_progress=_progress)
    assert error == "x" * 2000
    assert run.status == "FAILED" and run.error_message == source.last_error == error
    assert run.finished_at == now and run.details["kept"] is True
    assert run.details["progress"] == {"stage": "FAILED", "message": "La sincronización falló.", "items_failed": 1}
    assert source.status == "ERROR" and source.last_sync_status == "FAILED"
