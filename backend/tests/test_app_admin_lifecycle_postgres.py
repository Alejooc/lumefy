import asyncio
import os
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.apps import admin_app_lifecycle, admin_app_impact, admin_update_app
from app.models.app_definition import AppDefinition
from app.models.app_install_event import AppInstallEvent
from app.models.company_app_install import CompanyAppInstall
from app.models.developer_marketplace import DeveloperApplication, DeveloperAppVersion
from app.models.integration import IntegrationSource, IntegrationSyncRun
from app.schemas.app_marketplace import AppDefinitionUpdate, AppLifecycleRequest


def test_admin_visibility_and_suspension_are_separate():
    url = os.getenv('LUMEFY_TEST_DATABASE_URL')
    if not url:
        pytest.skip('PostgreSQL temporal no configurado')

    async def exercise():
        schema = 'lifecycle_' + uuid4().hex
        engine = create_async_engine(url, connect_args={'server_settings': {'search_path': schema}})
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        try:
            async with engine.begin() as conn:
                await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
                for model in (AppDefinition, DeveloperApplication, DeveloperAppVersion, CompanyAppInstall,
                              IntegrationSource, IntegrationSyncRun, AppInstallEvent):
                    await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
            admin = SimpleNamespace(id=uuid4(), is_superuser=True)
            async with sessions() as db:
                app = AppDefinition(slug='native-test', name='Prueba', is_active=True, is_listed=True)
                db.add(app)
                await db.flush()
                installs = [CompanyAppInstall(company_id=uuid4(), app_id=app.id, is_enabled=True,
                            installed_version='1.0.0', api_key_hash='test') for _ in range(2)]
                db.add_all(installs)
                await db.flush()
                source = IntegrationSource(company_id=installs[0].company_id, app_install_id=installs[0].id,
                    name='QA', base_url='https://example.test', credentials={}, is_active=True)
                db.add(source)
                await db.flush()
                run = IntegrationSyncRun(source_id=source.id, status='QUEUED')
                db.add(run)
                await db.commit()
                await admin_update_app('native-test', AppDefinitionUpdate(is_listed=False), db, admin)
                assert not app.is_listed and app.is_active and all(i.is_enabled for i in installs)
                assert (await admin_app_impact('native-test', db, admin))['active_companies'] == 2
                with pytest.raises(HTTPException):
                    await admin_app_lifecycle('native-test', AppLifecycleRequest(action='suspend', reason='Prueba'), db, admin)
                await admin_app_lifecycle('native-test', AppLifecycleRequest(action='suspend', reason='Prueba', confirmed=True), db, admin)
                assert not app.is_active and not source.is_active and run.status == 'CANCELLED'
                assert all(not i.is_enabled and i.api_key_hash is None for i in installs)
                await admin_app_lifecycle('native-test', AppLifecycleRequest(action='reactivate', reason='Prueba', confirmed=True), db, admin)
                assert app.is_active and not app.is_listed and all(not i.is_enabled for i in installs)
                developer = DeveloperApplication(organization_id=uuid4(), slug='native-test', definition_id=app.id)
                db.add(developer)
                await db.commit()
                with pytest.raises(HTTPException):
                    await admin_update_app('native-test', AppDefinitionUpdate(is_listed=True), db, admin)
                with pytest.raises(HTTPException):
                    await admin_app_lifecycle('native-test', AppLifecycleRequest(action='suspend', reason='Prueba', confirmed=True), db, admin)
        finally:
            async with engine.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
            await engine.dispose()

    asyncio.run(exercise())
