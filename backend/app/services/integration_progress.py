"""Progress event construction shared by integration sync use cases."""

from typing import Any, Awaitable, Callable

ProgressCallback = Callable[[dict[str, Any]], Awaitable[None]]


def build_terminal_progress(run: Any, *, stage: str, message: str) -> dict[str, Any]:
    """Build the shared completed/failed progress payload for a sync run."""
    details = run.details or {}
    current = run.products_processed or run.inventory_processed or int(details.get("orders_processed") or 0)
    return {
        "stage": stage,
        "message": message,
        "percent": 100,
        "current": current,
        "total": current,
        "items_failed": run.items_failed,
        "created": run.products_created,
        "updated": run.products_updated or run.inventory_updated,
    }


async def report_progress(
    progress_callback: ProgressCallback | None,
    *,
    stage: str,
    message: str,
    percent: int,
    current: int = 0,
    total: int | None = None,
    entity: str | None = None,
    page: int | None = None,
    pages_total: int | None = None,
    items_received: int | None = None,
    items_total: int | None = None,
    items_failed: int | None = None,
    created: int | None = None,
    updated: int | None = None,
) -> None:
    if not progress_callback:
        return
    progress: dict[str, Any] = {
        "stage": stage,
        "message": message,
        "percent": max(0, min(100, int(percent))),
        "current": max(0, int(current)),
    }
    for key, value in {
        "total": total,
        "entity": entity,
        "page": page,
        "pages_total": pages_total,
        "items_received": items_received,
        "items_total": items_total,
        "items_failed": items_failed,
        "created": created,
        "updated": updated,
    }.items():
        if value is not None:
            progress[key] = value
    await progress_callback(progress)


async def report_batch_progress(
    progress_callback: ProgressCallback | None,
    run: Any,
    *,
    entity: str,
    label: str,
    current: int,
    total: int,
    updated_field: str,
    created_field: str | None = None,
    interval: int = 25,
) -> None:
    """Report periodic catalog/inventory progress with the shared payload shape."""
    if not progress_callback or (current != total and current % interval != 0):
        return
    await report_progress(
        progress_callback,
        stage="PROCESSING",
        message=f"Procesando {label}: {current} de {total} registros.",
        percent=45 + int(50 * current / max(1, total)),
        current=current,
        total=total,
        entity=entity,
        items_received=total,
        items_total=total,
        items_failed=run.items_failed,
        created=getattr(run, created_field) if created_field else None,
        updated=getattr(run, updated_field),
    )
