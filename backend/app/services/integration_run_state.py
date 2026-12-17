"""Terminal state transitions for external integration sync runs."""

from datetime import datetime
from typing import Any, Callable


def fail_missing_source_run(run: Any, *, finished_at: datetime) -> None:
    """Fail a queued run whose integration source was deleted before execution."""
    run.status = "FAILED"
    run.finished_at = finished_at
    run.error_message = "El origen de datos ya no existe."


def complete_sync_run(run: Any, source: Any, *, finished_at: datetime, build_terminal_progress: Callable[..., dict[str, Any]]) -> None:
    """Mark a synchronized run and its source successful or partially successful."""
    run.status = "PARTIAL" if run.items_failed else "SUCCESS"
    run.finished_at = finished_at
    run.details = {
        **(run.details or {}),
        "progress": build_terminal_progress(
            run,
            stage="COMPLETED",
            message="Sincronización completada." if run.status == "SUCCESS" else "Sincronización completada con alertas.",
        ),
    }
    source.status = "CONNECTED"
    source.last_synced_at = finished_at
    if run.sync_type in {"CATALOG", "FULL"}:
        source.last_catalog_synced_at = finished_at
    if run.sync_type in {"INVENTORY", "FULL"}:
        source.last_inventory_synced_at = finished_at
    source.last_sync_status = run.status
    source.last_error = None


def fail_sync_run(run: Any, source: Any, error: Exception, *, finished_at: datetime, build_terminal_progress: Callable[..., dict[str, Any]]) -> str:
    """Mark run and source failed, returning the persisted error text."""
    error_message = str(error)[:2000]
    run.status = "FAILED"
    run.finished_at = finished_at
    run.error_message = error_message
    run.details = {
        **(run.details or {}),
        "progress": build_terminal_progress(run, stage="FAILED", message="La sincronización falló."),
    }
    source.status = "ERROR"
    source.last_sync_status = "FAILED"
    source.last_error = error_message
    return error_message
