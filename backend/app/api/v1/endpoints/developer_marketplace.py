"""Developer workspace and platform review. Membership never grants tenant access."""
import re
import os
import hashlib
import secrets
from datetime import datetime, timezone, timedelta
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import get_current_user
from app.core.database import get_db
from app.core.permissions import PermissionChecker
from app.models.app_definition import AppDefinition
from app.models.app_install_event import AppInstallEvent
from app.models.company_app_install import CompanyAppInstall
from app.models.developer_marketplace import (
    DeveloperApplication, DeveloperAppVersion, DeveloperAsset, DeveloperMembership, DeveloperOrganization,
    DeveloperAppInvitation,
)
from app.models.user import User
from app.services.app_lifecycle import pause_app_connections, revoke_install_credentials
from app.services.image_upload import MAX_IMAGE_BYTES, validated_image_metadata
from app.services.developer_sandbox import sandbox_token

router = APIRouter()
SCOPES = {"products:read"}
CAPABILITIES = {"external_api", "webhooks", "webhook_consumer"}


class OrganizationIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)


class MemberIn(BaseModel):
    email: str = Field(max_length=254)
    role: Literal["EDITOR", "VIEWER"]


class ApplicationIn(BaseModel):
    slug: str = Field(pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$", max_length=80)


class Manifest(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    description: str = Field(min_length=10, max_length=2000)
    category: str = Field(default="Integraciones", max_length=80)
    distribution: Literal["public", "private"] = "public"
    requested_scopes: list[str] = Field(default_factory=list, max_length=20)
    capabilities: list[str] = Field(default_factory=list, max_length=10)
    support_url: str
    privacy_url: str
    docs_url: str
    setup_url: str | None = None
    events_url: str | None = None
    icon_url: str | None = None
    screenshots: list[str] = Field(default_factory=list, max_length=8)
    test_evidence: str = Field(default="", max_length=4000)
    pricing_model: Literal["free"] = "free"

    @field_validator("support_url", "privacy_url", "docs_url", "setup_url", "events_url", "icon_url", "screenshots")
    @classmethod
    def secure_urls(cls, value, info):
        for url in value if isinstance(value, list) else [value]:
            if url is None:
                continue
            if url.startswith("asset:") and info.field_name in {"icon_url", "screenshots"}:
                try:
                    UUID(url.removeprefix("asset:"))
                    continue
                except ValueError:
                    raise ValueError("Identificador de imagen inválido")
            parsed = urlsplit(url)
            if parsed.scheme != "https" or not parsed.hostname or parsed.username or parsed.password:
                raise ValueError("Se requiere una URL HTTPS sin credenciales")
        return value

    @field_validator("requested_scopes")
    @classmethod
    def supported_scopes(cls, value):
        if set(value) - SCOPES or len(value) != len(set(value)):
            raise ValueError("Permisos no admitidos o repetidos")
        return value

    @field_validator("capabilities")
    @classmethod
    def supported_capabilities(cls, value):
        if set(value) - CAPABILITIES or len(value) != len(set(value)):
            raise ValueError("Capacidades no admitidas o repetidas")
        return value


class VersionIn(BaseModel):
    version: str = Field(pattern=r"^\d+\.\d+\.\d+$", max_length=40)
    manifest: Manifest


class ReviewIn(BaseModel):
    action: Literal["review", "request_changes", "approve", "publish", "suspend", "withdraw", "rollback"]
    reason: str = Field(min_length=3, max_length=1000)


TRANSITIONS = {
    ("DRAFT", "submit"): "SUBMITTED",
    ("CHANGES_REQUESTED", "reopen"): "DRAFT",
    ("SUBMITTED", "review"): "IN_REVIEW",
    ("IN_REVIEW", "request_changes"): "CHANGES_REQUESTED",
    ("IN_REVIEW", "approve"): "APPROVED",
    ("APPROVED", "publish"): "PUBLISHED",
    ("PUBLISHED", "suspend"): "SUSPENDED",
    ("PUBLISHED", "withdraw"): "WITHDRAWN",
    ("SUSPENDED", "withdraw"): "WITHDRAWN",
}


def transition(version: DeveloperAppVersion, action: str, actor_id: UUID, reason: str):
    status = TRANSITIONS.get((version.status, action))
    if not status:
        raise HTTPException(409, "La acción no está disponible en el estado actual")
    version.status = status
    version.history = [*(version.history or []), {
        "status": status, "actor_id": str(actor_id), "reason": reason,
        "at": datetime.now(timezone.utc).isoformat(),
    }]


async def apply_published_manifest(db, app, version, definition):
    manifest = await manifest_assets(db, Manifest.model_validate(version.manifest).model_dump(),
                                     app.organization_id, publish=True)
    org = await db.get(DeveloperOrganization, app.organization_id)
    for key in ("name", "description", "category", "requested_scopes", "capabilities", "support_url",
                "privacy_url", "docs_url", "setup_url", "icon_url", "screenshots"):
        setattr(definition, key, manifest[key])
    definition.publisher_name = org.name
    definition.version = version.version
    definition.default_config = {**(definition.default_config or {}), "events_url": manifest["events_url"]}
    definition.pricing_model, definition.monthly_price = "free", 0
    definition.is_active = True
    definition.is_listed = manifest["distribution"] == "public"


async def membership(db, organization_id, user_id, *, write=False, owner=False):
    member = await db.get(DeveloperMembership, (organization_id, user_id))
    if not member or (owner and member.role != "OWNER") or (write and member.role == "VIEWER"):
        raise HTTPException(404, "Organización no encontrada")
    return member


async def owned_app(db, app_id, user_id, *, write=False):
    app = await db.get(DeveloperApplication, app_id)
    if not app:
        raise HTTPException(404, "Aplicación no encontrada")
    await membership(db, app.organization_id, user_id, write=write)
    return app


def version_out(version):
    return {"id": version.id, "application_id": version.application_id, "version": version.version,
            "manifest": version.manifest, "status": version.status, "history": version.history}


def asset_root():
    return Path(os.environ.get("DEVELOPER_ASSET_DIR") or
                Path(__file__).resolve().parents[4] / "private" / "developer-assets")


async def manifest_assets(db, manifest, organization_id, *, publish=False):
    result = dict(manifest)
    references = [result.get("icon_url"), *result.get("screenshots", [])]
    replacements = {}
    for ref in references:
        if not ref or not ref.startswith("asset:"):
            continue
        asset = await db.get(DeveloperAsset, UUID(ref.removeprefix("asset:")))
        if not asset or asset.organization_id != organization_id:
            raise HTTPException(404, "Imagen no encontrada para este editor")
        if publish:
            asset.is_public = True
        replacements[ref] = f"/api/v1/developer-marketplace/assets/{asset.id}"
    if publish:
        result["icon_url"] = replacements.get(result.get("icon_url"), result.get("icon_url"))
        result["screenshots"] = [replacements.get(ref, ref) for ref in result.get("screenshots", [])]
    return result


@router.post("/organizations/{org_id}/assets", status_code=201)
async def upload_asset(org_id: UUID, file: UploadFile = File(...), db: AsyncSession = Depends(get_db),
                       user: User = Depends(get_current_user)):
    await membership(db, org_id, user.id, write=True)
    content = await file.read(MAX_IMAGE_BYTES + 1)
    extension, mime, _, _ = validated_image_metadata(content)
    asset = DeveloperAsset(id=uuid4(), organization_id=org_id, extension=extension,
                           content_type=mime, is_public=False)
    root = asset_root()
    root.mkdir(parents=True, exist_ok=True)
    path = root / f"{asset.id}{extension}"
    with path.open("xb") as out:
        out.write(content)
    try:
        db.add(asset)
        await db.commit()
    except Exception:
        path.unlink(missing_ok=True)
        raise
    return {"reference": f"asset:{asset.id}"}


@router.get("/assets/{asset_id}")
async def public_asset(asset_id: UUID, db: AsyncSession = Depends(get_db)):
    asset = await db.get(DeveloperAsset, asset_id)
    if not asset or not asset.is_public:
        raise HTTPException(404, "Imagen no encontrada")
    path = asset_root() / f"{asset.id}{asset.extension}"
    if not path.is_file():
        raise HTTPException(404, "Imagen no encontrada")
    return FileResponse(path, media_type=asset.content_type, headers={"X-Content-Type-Options": "nosniff"})


@router.get("/workspace")
async def workspace(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    rows = (await db.execute(select(DeveloperOrganization, DeveloperMembership.role).join(
        DeveloperMembership, DeveloperMembership.organization_id == DeveloperOrganization.id
    ).where(DeveloperMembership.user_id == user.id))).all()
    return [{"id": org.id, "name": org.name, "role": role} for org, role in rows]


@router.post("/organizations", status_code=201)
async def create_organization(body: OrganizationIn, db: AsyncSession = Depends(get_db),
                              user: User = Depends(get_current_user)):
    org = DeveloperOrganization(name=body.name.strip())
    db.add(org)
    await db.flush()
    db.add(DeveloperMembership(organization_id=org.id, user_id=user.id, role="OWNER"))
    await db.commit()
    return {"id": org.id, "name": org.name, "role": "OWNER"}


@router.post("/organizations/{org_id}/members", status_code=201)
async def add_member(org_id: UUID, body: MemberIn, db: AsyncSession = Depends(get_db),
                     user: User = Depends(get_current_user)):
    await membership(db, org_id, user.id, owner=True)
    target = await db.scalar(select(User).where(User.email == body.email.strip().lower(), User.is_active.is_(True)))
    if not target:
        raise HTTPException(404, "La cuenta invitada no existe")
    if await db.get(DeveloperMembership, (org_id, target.id)):
        raise HTTPException(409, "La cuenta ya pertenece al editor")
    db.add(DeveloperMembership(organization_id=org_id, user_id=target.id, role=body.role))
    await db.commit()
    return {"role": body.role}


@router.get("/organizations/{org_id}/apps")
async def list_apps(org_id: UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await membership(db, org_id, user.id)
    apps = (await db.scalars(select(DeveloperApplication).where(
        DeveloperApplication.organization_id == org_id
    ))).all()
    return [{"id": app.id, "slug": app.slug, "definition_id": app.definition_id} for app in apps]


@router.post("/organizations/{org_id}/apps", status_code=201)
async def create_app(org_id: UUID, body: ApplicationIn, db: AsyncSession = Depends(get_db),
                     user: User = Depends(get_current_user)):
    await membership(db, org_id, user.id, write=True)
    if await db.scalar(select(AppDefinition.id).where(AppDefinition.slug == body.slug)):
        raise HTTPException(409, "El identificador ya está registrado")
    app = DeveloperApplication(organization_id=org_id, slug=body.slug)
    db.add(app)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "El identificador ya está registrado")
    return {"id": app.id, "slug": app.slug}


@router.get("/apps/{app_id}/versions")
async def list_versions(app_id: UUID, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    await owned_app(db, app_id, user.id)
    versions = (await db.scalars(select(DeveloperAppVersion).where(
        DeveloperAppVersion.application_id == app_id
    ))).all()
    return [version_out(v) for v in versions]


@router.post("/apps/{app_id}/versions/{version_id}/sandbox")
async def create_sandbox_token(app_id: UUID, version_id: UUID, db: AsyncSession = Depends(get_db),
                               user: User = Depends(get_current_user)):
    app = await owned_app(db, app_id, user.id, write=True)
    version = await db.scalar(select(DeveloperAppVersion).where(
        DeveloperAppVersion.id == version_id, DeveloperAppVersion.application_id == app_id))
    if not version:
        raise HTTPException(404, "Versión no encontrada")
    return await sandbox_token(db, app, version)


@router.post("/apps/{app_id}/versions", status_code=201)
async def create_version(app_id: UUID, body: VersionIn, db: AsyncSession = Depends(get_db),
                         user: User = Depends(get_current_user)):
    app = await owned_app(db, app_id, user.id, write=True)
    await manifest_assets(db, body.manifest.model_dump(), app.organization_id)
    version = DeveloperAppVersion(application_id=app_id, version=body.version,
                                  manifest=body.manifest.model_dump(), status="DRAFT", history=[])
    db.add(version)
    try:
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(409, "Esta versión ya existe")
    return version_out(version)


@router.put("/apps/{app_id}/versions/{version_id}")
async def edit_version(app_id: UUID, version_id: UUID, body: VersionIn,
                       db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    app = await owned_app(db, app_id, user.id, write=True)
    await manifest_assets(db, body.manifest.model_dump(), app.organization_id)
    version = await db.scalar(select(DeveloperAppVersion).where(
        DeveloperAppVersion.id == version_id, DeveloperAppVersion.application_id == app_id
    ).with_for_update())
    if not version:
        raise HTTPException(404, "Versión no encontrada")
    if version.status not in {"DRAFT", "CHANGES_REQUESTED"} or version.version != body.version:
        raise HTTPException(409, "Solo se puede editar el manifiesto de un borrador")
    if version.status == "CHANGES_REQUESTED":
        transition(version, "reopen", user.id, "Cambios guardados por el editor")
    version.manifest = body.manifest.model_dump()
    await db.commit()
    return version_out(version)


@router.post("/apps/{app_id}/invitations", status_code=201)
async def create_invitation(app_id: UUID, db: AsyncSession = Depends(get_db),
                            user: User = Depends(get_current_user)):
    app = await owned_app(db, app_id, user.id, write=True)
    definition = await db.get(AppDefinition, app.definition_id) if app.definition_id else None
    if not definition or not definition.is_active or definition.is_listed:
        raise HTTPException(409, "Publica primero una versión privada")
    token = secrets.token_urlsafe(32)
    expires = datetime.now(timezone.utc) + timedelta(days=7)
    db.add(DeveloperAppInvitation(definition_id=definition.id,
        token_hash=hashlib.sha256(token.encode()).hexdigest(), expires_at=expires))
    await db.commit()
    return {"invitation": token, "expires_at": expires}


@router.post("/apps/{app_id}/versions/{version_id}/submit")
async def submit(app_id: UUID, version_id: UUID, db: AsyncSession = Depends(get_db),
                 user: User = Depends(get_current_user)):
    await owned_app(db, app_id, user.id, write=True)
    version = await db.scalar(select(DeveloperAppVersion).where(
        DeveloperAppVersion.id == version_id, DeveloperAppVersion.application_id == app_id
    ).with_for_update())
    if not version:
        raise HTTPException(404, "Versión no encontrada")
    transition(version, "submit", user.id, "Enviada a revisión")
    await db.commit()
    return version_out(version)


@router.get("/review")
async def review_queue(db: AsyncSession = Depends(get_db),
                       user: User = Depends(PermissionChecker("manage_saas"))):
    versions = (await db.scalars(select(DeveloperAppVersion).where(
        DeveloperAppVersion.status != "DRAFT"
    ).order_by(DeveloperAppVersion.created_at.desc()))).all()
    apps = {a.id: a for a in (await db.scalars(select(DeveloperApplication))).all()}
    orgs = {o.id: o.name for o in (await db.scalars(select(DeveloperOrganization))).all()}
    published = {(v.application_id, v.version): v.manifest for v in versions if v.status == "PUBLISHED"}
    definitions = {d.id: d.version for d in (await db.scalars(select(AppDefinition).where(
        AppDefinition.id.in_([a.definition_id for a in apps.values() if a.definition_id])
    ))).all()}
    impact = dict((await db.execute(select(CompanyAppInstall.app_id, func.count(
        func.distinct(CompanyAppInstall.company_id)
    )).where(CompanyAppInstall.is_enabled.is_(True)).group_by(CompanyAppInstall.app_id))).all())
    result = []
    for version in versions:
        app = apps[version.application_id]
        previous = published.get((app.id, definitions.get(app.definition_id)), {})
        changes = {key: {"before": previous.get(key), "after": value}
                   for key, value in version.manifest.items() if previous.get(key) != value}
        result.append({**version_out(version), "app_slug": app.slug,
                       "publisher": orgs.get(app.organization_id), "changes": changes,
                       "active_companies": impact.get(app.definition_id, 0)})
    return result


@router.post("/review/{version_id}")
async def review_version(version_id: UUID, body: ReviewIn, db: AsyncSession = Depends(get_db),
                         user: User = Depends(PermissionChecker("manage_saas"))):
    version = await db.scalar(select(DeveloperAppVersion).where(
        DeveloperAppVersion.id == version_id
    ).with_for_update())
    if not version:
        raise HTTPException(404, "Versión no encontrada")
    app = await db.get(DeveloperApplication, version.application_id, with_for_update=True)
    if await db.get(DeveloperMembership, (app.organization_id, user.id)):
        raise HTTPException(403, "El editor no puede revisar su propia aplicación")
    if body.action == "rollback":
        definition = await db.get(AppDefinition, app.definition_id) if app.definition_id else None
        if not definition or version.status != "PUBLISHED" or definition.version == version.version and definition.is_active:
            raise HTTPException(409, "Selecciona una versión publicada anterior")
        await apply_published_manifest(db, app, version, definition)
        version.history = [*(version.history or []), {"status": "ROLLBACK", "actor_id": str(user.id),
            "reason": body.reason, "at": datetime.now(timezone.utc).isoformat()}]
        await db.commit()
        return version_out(version)
    transition(version, body.action, user.id, body.reason)
    if body.action == "publish":
        definition = await db.get(AppDefinition, app.definition_id) if app.definition_id else None
        if definition and tuple(map(int, version.version.split("."))) <= tuple(map(int, definition.version.split("."))):
            raise HTTPException(409, "La versión debe ser posterior a la publicada")
        if not definition:
            if await db.scalar(select(AppDefinition.id).where(AppDefinition.slug == app.slug)):
                raise HTTPException(409, "El identificador pertenece a otra aplicación")
            definition = AppDefinition(slug=app.slug, name=version.manifest["name"])
            db.add(definition)
        await apply_published_manifest(db, app, version, definition)
        await db.flush()
        app.definition_id = definition.id
    elif body.action in ("suspend", "withdraw") and app.definition_id:
        definition = await db.get(AppDefinition, app.definition_id)
        if definition:
            latest = definition.version == version.version
            if latest:
                definition.is_active = False
            query = select(CompanyAppInstall).where(
                CompanyAppInstall.app_id == definition.id, CompanyAppInstall.is_enabled.is_(True))
            if not latest:
                query = query.where(CompanyAppInstall.installed_version == version.version)
            installs = (await db.scalars(query.with_for_update())).all()
            for install in installs:
                install.is_enabled = False
                await pause_app_connections(db, app_install_id=install.id, company_id=install.company_id,
                                            now=datetime.now(timezone.utc).replace(tzinfo=None))
                revoke_install_credentials(install)
                db.add(AppInstallEvent(company_id=install.company_id, app_id=definition.id,
                    event_type="platform_withdrawn" if body.action == "withdraw" else "platform_suspended", triggered_by_user_id=user.id,
                    payload={"version": version.version, "reason": body.reason}))
    await db.commit()
    return version_out(version)
