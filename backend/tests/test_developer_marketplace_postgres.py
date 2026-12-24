import asyncio
import os
from io import BytesIO
from types import SimpleNamespace
from uuid import UUID, uuid4

import pytest
from fastapi import HTTPException
from fastapi import UploadFile
from PIL import Image
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.developer_marketplace import (
    ApplicationIn, OrganizationIn, ReviewIn, VersionIn, create_app, create_organization,
    create_version, edit_version, public_asset, review_version, submit, upload_asset, create_invitation,
)
from app.api.v1.endpoints.apps import redeem_invitation, visible_app
from app.schemas.app_marketplace import AppInvitationRedeem
from app.models.app_definition import AppDefinition
from app.models.app_install_event import AppInstallEvent
from app.models.company_app_install import CompanyAppInstall
from app.models.developer_marketplace import (
    DeveloperApplication, DeveloperAppVersion, DeveloperAsset, DeveloperMembership, DeveloperOrganization,
    DeveloperAppInvitation,
)
from app.models.integration import IntegrationSource, IntegrationSyncRun


def test_developer_review_and_suspension_in_postgres(tmp_path, monkeypatch):
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    monkeypatch.setenv("DEVELOPER_ASSET_DIR", str(tmp_path))
    asyncio.run(exercise(url))


async def exercise(url):
    schema = "developer_test_" + uuid4().hex
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    tables = [
        AppDefinition, DeveloperOrganization, DeveloperMembership, DeveloperAsset, DeveloperApplication,
        DeveloperAppVersion, DeveloperAppInvitation, CompanyAppInstall, IntegrationSource, IntegrationSyncRun, AppInstallEvent,
    ]
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for model in tables:
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        owner, reviewer, outsider = (SimpleNamespace(id=uuid4()) for _ in range(3))
        async with sessions() as db:
            org = await create_organization(OrganizationIn(name="Editor de prueba"), db, owner)
            app = await create_app(org["id"], ApplicationIn(slug="test-connector"), db, owner)
            image = BytesIO()
            Image.new("RGB", (8, 8), "blue").save(image, format="PNG")
            image.seek(0)
            uploaded = await upload_asset(org["id"], UploadFile(image, filename="icon.png"), db, owner)
            asset_id = UUID(uploaded["reference"].removeprefix("asset:"))
            with pytest.raises(HTTPException):
                await public_asset(asset_id, db)
            body = VersionIn(version="1.0.0", manifest={
                "name": "Conector de prueba", "description": "Conector sintético de catálogo",
                "support_url": "https://example.test/support", "privacy_url": "https://example.test/privacy",
                "docs_url": "https://example.test/docs", "requested_scopes": ["products:read"],
                "capabilities": ["external_api"], "icon_url": uploaded["reference"],
                "test_evidence": "Lectura del catálogo aislado verificada.",
            })
            with pytest.raises(HTTPException) as denied:
                await create_version(app["id"], body, db, outsider)
            assert denied.value.status_code == 404
            rejected = await create_version(app["id"], VersionIn(version="0.9.0", manifest=body.manifest.model_dump()), db, owner)
            await submit(app["id"], rejected["id"], db, owner)
            await review_version(rejected["id"], ReviewIn(action="review", reason="Revisión de prueba"), db, reviewer)
            await review_version(rejected["id"], ReviewIn(action="request_changes", reason="Completar ficha"), db, reviewer)
            corrected = await edit_version(app["id"], rejected["id"], VersionIn(version="0.9.0", manifest=body.manifest.model_dump()), db, owner)
            assert corrected["status"] == "DRAFT"
            await submit(app["id"], rejected["id"], db, owner)
            with pytest.raises(HTTPException) as immutable:
                await edit_version(app["id"], rejected["id"], VersionIn(version="0.9.0", manifest=body.manifest.model_dump()), db, owner)
            assert immutable.value.status_code == 409
            version = await create_version(app["id"], body, db, owner)
            assert version["manifest"]["test_evidence"] == "Lectura del catálogo aislado verificada."
            assert version["manifest"]["pricing_model"] == "free"
            await submit(app["id"], version["id"], db, owner)
            with pytest.raises(HTTPException) as self_review:
                await review_version(version["id"], ReviewIn(action="review", reason="Revisión propia"), db, owner)
            assert self_review.value.status_code == 403
            for action in ("review", "approve", "publish"):
                await review_version(version["id"], ReviewIn(action=action, reason="Validación de prueba"), db, reviewer)
            definition = await db.scalar(select(AppDefinition).where(AppDefinition.slug == "test-connector"))
            assert definition.publisher_name == "Editor de prueba" and definition.is_listed
            assert definition.icon_url.endswith(str(asset_id))
            assert (await public_asset(asset_id, db)).path.is_file()
            private_manifest = {**body.manifest.model_dump(), "distribution": "private"}
            private = await create_version(app["id"], VersionIn(version="2.0.0", manifest=private_manifest), db, owner)
            await submit(app["id"], private["id"], db, owner)
            for action in ("review", "approve", "publish"):
                await review_version(private["id"], ReviewIn(action=action, reason="Prueba privada"), db, reviewer)
            assert not definition.is_listed
            invitation = await create_invitation(app["id"], db, owner)
            company_a, company_b = uuid4(), uuid4()
            await redeem_invitation(AppInvitationRedeem(invitation=invitation["invitation"]), db,
                                    SimpleNamespace(company_id=company_a))
            assert await db.scalar(select(AppDefinition.id).where(visible_app(company_a))) == definition.id
            assert await db.scalar(select(AppDefinition.id).where(visible_app(company_b))) is None
            with pytest.raises(HTTPException):
                await redeem_invitation(AppInvitationRedeem(invitation=invitation["invitation"]), db,
                                        SimpleNamespace(company_id=company_b))
            await review_version(version["id"], ReviewIn(action="rollback", reason="Restauración de prueba"), db, reviewer)
            assert definition.is_listed and definition.version == "1.0.0"
            install = CompanyAppInstall(company_id=uuid4(), app_id=definition.id, is_enabled=True,
                                        installed_version="1.0.0", api_key_hash="old")
            db.add(install)
            await db.flush()
            source = IntegrationSource(company_id=install.company_id, app_install_id=install.id,
                                       name="Fuente ficticia", base_url="https://example.test",
                                       is_active=True, credentials={}, configuration={})
            db.add(source)
            await db.flush()
            run = IntegrationSyncRun(source_id=source.id, status="QUEUED", details={})
            db.add(run)
            await db.commit()
            await review_version(version["id"], ReviewIn(action="suspend", reason="Prueba de suspensión"), db, reviewer)
            assert not definition.is_active and not install.is_enabled
            assert install.api_key_hash is None and not source.is_active and run.status == "CANCELLED"
            await review_version(version["id"], ReviewIn(action="withdraw", reason="Retirada de prueba"), db, reviewer)
            with pytest.raises(HTTPException):
                await review_version(version["id"], ReviewIn(action="rollback", reason="Versión retirada"), db, reviewer)
            await review_version(private["id"], ReviewIn(action="rollback", reason="Restauración compatible"), db, reviewer)
            assert definition.is_active and definition.version == "2.0.0" and not install.is_enabled
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
