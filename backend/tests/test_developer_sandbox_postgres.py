import asyncio
import os
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.models.company import Company
from app.models.product import Product
from app.models.developer_marketplace import (
    DeveloperOrganization, DeveloperApplication, DeveloperAppVersion, DeveloperSandbox,
)
from app.services.developer_sandbox import sandbox_company, sandbox_token, catalog_page


def test_isolated_developer_catalog():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(exercise(url))


async def exercise(url):
    schema = "developer_sandbox_" + uuid4().hex
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for model in (Company, Product, DeveloperOrganization, DeveloperApplication, DeveloperAppVersion, DeveloperSandbox):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions() as db:
            orgs = [DeveloperOrganization(name=name) for name in ("Editor A", "Editor B")]
            db.add_all(orgs)
            await db.flush()
            apps = [DeveloperApplication(organization_id=o.id, slug="sandbox-" + str(i)) for i, o in enumerate(orgs)]
            db.add_all(apps)
            await db.flush()
            manifest = {"capabilities": ["external_api"], "requested_scopes": ["products:read"]}
            versions = [DeveloperAppVersion(application_id=a.id, version="1.0.0", status="DRAFT",
                                            manifest=dict(manifest), history=[]) for a in apps]
            db.add_all(versions)
            await db.commit()
            first = await sandbox_token(db, apps[0], versions[0])
            again = await sandbox_token(db, apps[0], versions[0])
            second = await sandbox_token(db, apps[1], versions[1])
            company_a = await sandbox_company(db, first["access_token"])
            assert company_a == await sandbox_company(db, again["access_token"])
            company_b = await sandbox_company(db, second["access_token"])
            assert company_a != company_b
            assert await db.scalar(select(func.count()).select_from(DeveloperSandbox)) == 2
            assert len((await catalog_page(db, company_a, None, 50))["data"]) == 1
            assert not (await db.get(Company, company_a)).is_active
            with pytest.raises(HTTPException) as invalid:
                await sandbox_company(db, "invalid")
            assert invalid.value.status_code == 401
            versions[0].manifest = {"capabilities": [], "requested_scopes": []}
            await db.commit()
            with pytest.raises(HTTPException) as revoked:
                await sandbox_company(db, first["access_token"])
            assert revoked.value.status_code == 401
            with pytest.raises(HTTPException) as denied:
                await sandbox_token(db, apps[0], versions[0])
            assert denied.value.status_code == 422
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
