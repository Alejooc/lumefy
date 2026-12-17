"""Coordinate one inventory sync while leaving transaction ownership to caller."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Awaitable, Callable

from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationSyncRun


@dataclass(frozen=True)
class InventorySyncServices:
    fetch_inventory: Callable[..., Awaitable[list[dict[str, Any]]]]
    endpoint_config: Callable[..., dict[str, Any]]
    load_embedded_inventory: Callable[..., Awaitable[list[dict[str, Any]]]]
    report_progress: Callable[..., Awaitable[None]]
    resolve_location: Callable[..., Awaitable[tuple[Any, Any]]]
    field_map: Callable[..., dict[str, Any]]
    report_batch_progress: Callable[..., Awaitable[None]]
    snapshot_writer: Callable[..., Any]
    record_error: Callable[..., None]
    sync_embedded_rows: Callable[..., Awaitable[int]]
    sync_inventory_row: Callable[..., Awaitable[None]]
    normalize_row: Callable[..., Any]
    resolve_targets: Callable[..., Awaitable[tuple[Any, Any]]]
    linked_product: Callable[..., Awaitable[Any]]
    linked_variant: Callable[..., Awaitable[Any]]


async def sync_inventory(
    db: AsyncSession,
    source: IntegrationSource,
    run: IntegrationSyncRun,
    *,
    services: InventorySyncServices,
    external_products: dict[str, Any] | None = None,
    external_variants: dict[str, Any] | None = None,
    embedded_inventory: list[dict[str, Any]] | None = None,
    progress_callback: Any = None,
) -> None:
    """Fetch, locate and apply stock rows without committing the outer run."""
    external_products = external_products or {}
    external_variants = external_variants or {}
    items = await services.fetch_inventory(
        db, source, external_products, external_variants, progress_callback,
    )
    if embedded_inventory is None:
        embedded_inventory = []
        if not services.endpoint_config(source, "inventory").get("path"):
            embedded_inventory = await services.load_embedded_inventory(
                db, source, run, progress_callback,
            )
    if not items and not embedded_inventory:
        run.details = {**(run.details or {}), "inventory_message": "El origen no devolvió existencias."}
        await services.report_progress(
            progress_callback,
            stage="PROCESSING",
            message="El origen no devolvió existencias.",
            percent=100,
            current=0,
            total=0,
            entity="inventory",
            items_received=0,
            items_total=0,
            items_failed=run.items_failed,
            updated=run.inventory_updated,
        )
        return

    branch, warehouse = await services.resolve_location(db, source)
    if not branch:
        records = len(items) + len(embedded_inventory)
        run.items_failed += records
        run.details = {**(run.details or {}), "inventory_error": "La empresa no tiene una sucursal activa."}
        services.record_error(run, "branch_not_configured", records=records)
        return

    mapping = services.field_map(source)
    run.inventory_processed = len(items) + len(embedded_inventory)
    inventory_total = run.inventory_processed
    await services.report_batch_progress(
        progress_callback, run, entity="inventory", label="inventario", current=0,
        total=inventory_total, updated_field="inventory_updated",
    )

    async def report_inventory_processed(current: int) -> None:
        await services.report_batch_progress(
            progress_callback, run, entity="inventory", label="inventario", current=current,
            total=inventory_total, updated_field="inventory_updated",
        )

    writer = services.snapshot_writer(
        db, source.company_id, branch.id, warehouse.id if warehouse else None, run,
    )
    upsert_inventory = writer.upsert
    inventory_current = await services.sync_embedded_rows(
        embedded_inventory,
        run,
        upsert_inventory=upsert_inventory,
        record_error=services.record_error,
        report_processed=report_inventory_processed,
    )

    for item in items:
        await services.sync_inventory_row(
            db,
            source,
            run,
            item,
            mapping,
            external_products,
            external_variants,
            normalize_row=services.normalize_row,
            resolve_targets=services.resolve_targets,
            linked_product=services.linked_product,
            linked_variant=services.linked_variant,
            upsert_inventory=upsert_inventory,
            record_error=services.record_error,
        )
        inventory_current += 1
        await report_inventory_processed(inventory_current)
