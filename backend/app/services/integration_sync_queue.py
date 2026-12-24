from __future__ import annotations

import os
import hashlib
import json
import uuid
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationSyncRun


class IntegrationSyncConflict(Exception):
    """Raised when an equivalent sync is already queued or running."""


STALE_SYNC_MINUTES = max(10, int(os.getenv("INTEGRATION_SYNC_STALE_MINUTES", "60")))


def configuration_fingerprint(configuration: dict[str, Any] | None) -> str:
    """Stable, secret-free identity for the reviewed connection configuration."""
    canonical = json.dumps(configuration or {}, sort_keys=True, separators=(",", ":"), default=str)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


async def enqueue_sync(
    db: AsyncSession,
    source: IntegrationSource,
    triggered_by_user_id: Any,
    *,
    sync_type: str,
    trigger_type: str = "MANUAL",
    commit: bool = True,
) -> IntegrationSyncRun:
    normalized_sync_type = sync_type.upper()
    normalized_trigger_type = trigger_type.upper()
    if normalized_sync_type not in {"CATALOG", "INVENTORY", "FULL", "ORDERS"}:
        raise ValueError("Tipo de sincronización no soportado")
    if normalized_trigger_type not in {"MANUAL", "SCHEDULED", "WEBHOOK"}:
        raise ValueError("Tipo de ejecución no soportado")
    active_run = (await db.execute(
        select(IntegrationSyncRun).where(
            IntegrationSyncRun.source_id == source.id,
            IntegrationSyncRun.sync_type == normalized_sync_type,
            IntegrationSyncRun.status.in_(["QUEUED", "RUNNING"]),
        ).limit(1)
    )).scalars().first()
    if active_run:
        last_touch = active_run.updated_at or active_run.started_at or active_run.queued_at
        stale_before = datetime.utcnow() - timedelta(minutes=STALE_SYNC_MINUTES)
        if normalized_trigger_type == "MANUAL" and last_touch and last_touch < stale_before:
            active_run.status = "FAILED"
            active_run.finished_at = datetime.utcnow()
            active_run.error_message = "La ejecución fue recuperada antes de iniciar una nueva ejecución manual."
            source.status = "ERROR"
            source.last_sync_status = "FAILED"
            source.last_error = active_run.error_message
            await db.flush()
        else:
            raise IntegrationSyncConflict("Ya existe una sincronización de este tipo en cola o en ejecución.")

    run = IntegrationSyncRun(
        id=uuid.uuid4(),
        company_id=source.company_id,
        source_id=source.id,
        triggered_by_user_id=triggered_by_user_id,
        created_by_id=triggered_by_user_id,
        sync_type=normalized_sync_type,
        trigger_type=normalized_trigger_type,
        status="QUEUED",
        queued_at=datetime.utcnow(),
        started_at=None,
        products_processed=0,
        products_created=0,
        products_updated=0,
        inventory_processed=0,
        inventory_updated=0,
        items_failed=0,
        details={"configuration_fingerprint": configuration_fingerprint(source.configuration)},
    )
    if not commit:
        # Keep the caller's event and run in the same transaction. A concurrent
        # unique-key conflict is isolated to this savepoint.
        try:
            async with db.begin_nested():
                db.add(run)
                await db.flush()
        except IntegrityError as exc:
            raise IntegrationSyncConflict("Ya existe una sincronización de este tipo en cola o en ejecución.") from exc
        return run
    db.add(run)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise IntegrationSyncConflict("Ya existe una sincronización de este tipo en cola o en ejecución.") from exc
    await db.refresh(run)
    return run
