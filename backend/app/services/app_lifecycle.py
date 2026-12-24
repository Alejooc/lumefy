"""Company-scoped shutdown behavior for app uninstallations."""

from datetime import datetime
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationSource, IntegrationSyncRun


def revoke_install_credentials(install: Any) -> None:
    install.api_key_prefix = None
    install.api_key_hash = None
    install.oauth_client_id = None
    install.oauth_client_secret_hash = None
    install.webhook_secret = None


async def pause_app_connections(
    db: AsyncSession,
    *,
    app_install_id: Any,
    company_id: Any,
    now: datetime,
) -> tuple[int, int]:
    sources = list((await db.scalars(
        select(IntegrationSource).where(
            IntegrationSource.app_install_id == app_install_id,
            IntegrationSource.company_id == company_id,
        )
    )).all())
    if not sources:
        return 0, 0

    source_ids = [source.id for source in sources]
    for source in sources:
        source.is_active = False
        source.status = "PAUSED"
        source.next_inventory_sync_at = None

    queued_runs = list((await db.scalars(
        select(IntegrationSyncRun).where(
            IntegrationSyncRun.source_id.in_(source_ids),
            IntegrationSyncRun.status == "QUEUED",
        )
    )).all())
    for run in queued_runs:
        run.status = "CANCELLED"
        run.finished_at = now
        run.error_message = "La app asociada se desinstaló antes de ejecutar la sincronización."
        run.details = {
            **(run.details or {}),
            "progress": {
                "stage": "CANCELLED",
                "message": "La sincronización se canceló porque la app fue desinstalada.",
            },
        }
    return len(sources), len(queued_runs)
