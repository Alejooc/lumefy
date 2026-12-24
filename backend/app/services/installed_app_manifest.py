"""Resolve capabilities against the version the merchant actually installed."""
from sqlalchemy import select

from app.models.developer_marketplace import DeveloperApplication, DeveloperAppVersion


async def installed_manifest(db, install, app):
    developer_id = await db.scalar(select(DeveloperApplication.id).where(
        DeveloperApplication.definition_id == app.id
    ))
    if developer_id:
        version = await db.scalar(select(DeveloperAppVersion).where(
            DeveloperAppVersion.application_id == developer_id,
            DeveloperAppVersion.version == install.installed_version,
            DeveloperAppVersion.status == "PUBLISHED",
        ))
        return version.manifest if version else None
    return {"capabilities": app.capabilities or [], "events_url": (app.default_config or {}).get("events_url")}
