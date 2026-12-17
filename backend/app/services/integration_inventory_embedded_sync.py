"""Write catalog-embedded stock rows and report their progress."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from app.models.integration import IntegrationSyncRun


async def sync_embedded_inventory_rows(
    rows: list[dict[str, Any]],
    run: IntegrationSyncRun,
    *,
    upsert_inventory: Callable[..., Awaitable[bool]],
    record_error: Callable[..., None],
    report_processed: Callable[[int], Awaitable[None]],
) -> int:
    processed = 0
    for row in rows:
        updated = await upsert_inventory(row["product"], row.get("variant"), row["quantity"])
        if not updated:
            run.items_failed += 1
            record_error(
                run,
                "stock_below_reserved",
                sku=row.get("sku"),
                quantity=row.get("quantity"),
            )
        processed += 1
        await report_processed(processed)
    return processed
