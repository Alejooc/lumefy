"""Validate the tenant installation that authorizes a connector."""

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.app_definition import AppDefinition
from app.models.company_app_install import CompanyAppInstall
from app.models.integration import IntegrationSource
from app.services.integration_connectors import get_connector


async def connector_access_allowed(db: AsyncSession, source: IntegrationSource) -> bool:
    connector = get_connector(source.provider_key)
    if not connector:
        return False
    if not source.app_install_id:
        return not bool(connector.app_slug)
    query = select(CompanyAppInstall.id).join(
        AppDefinition, AppDefinition.id == CompanyAppInstall.app_id
    ).where(
        CompanyAppInstall.id == source.app_install_id,
        CompanyAppInstall.company_id == source.company_id,
        CompanyAppInstall.is_enabled.is_(True),
        AppDefinition.is_active.is_(True),
    )
    if connector.app_slug:
        query = query.where(AppDefinition.slug == connector.app_slug)
    return await db.scalar(query) is not None
