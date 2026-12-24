"""Versioned, installation-scoped API for remote applications (OAuth client credentials)."""
import hashlib
import hmac
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import jwt
from fastapi import APIRouter, Depends, Form, HTTPException, Query, Request
from fastapi.security import HTTPBasic, HTTPBasicCredentials, HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.app_security import verify_api_key
from app.core.config import settings
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.models.app_definition import AppDefinition
from app.models.company_app_install import CompanyAppInstall
from app.services.installed_app_manifest import installed_manifest
from app.services.developer_sandbox import catalog_page, sandbox_company

router = APIRouter()
basic = HTTPBasic(auto_error=False)
bearer = HTTPBearer(auto_error=False)
AUDIENCE = "lumefy-external-apps-v1"
TOKEN_SECONDS = 600


def credential_generation(secret_hash: str) -> str:
    return hmac.new(settings.SECRET_KEY.encode(), secret_hash.encode(), hashlib.sha256).hexdigest()


async def active_install(db, install_id):
    row = (await db.execute(select(CompanyAppInstall, AppDefinition).join(
        AppDefinition, AppDefinition.id == CompanyAppInstall.app_id
    ).where(CompanyAppInstall.id == install_id, CompanyAppInstall.is_enabled.is_(True),
            AppDefinition.is_active.is_(True)))).first()
    if not row:
        raise HTTPException(401, "Instalación inactiva")
    install, app = row
    manifest = await installed_manifest(db, install, app)
    if not manifest or "external_api" not in (manifest.get("capabilities") or []) or not install.oauth_client_secret_hash:
        raise HTTPException(401, "API de aplicación no habilitada")
    return install, app


@router.post("/oauth/token")
@limiter.limit("30/minute")
async def token(request: Request, grant_type: str = Form(...), scope: str = Form(""),
                credentials: HTTPBasicCredentials | None = Depends(basic), db: AsyncSession = Depends(get_db)):
    if grant_type != "client_credentials":
        raise HTTPException(400, "grant_type no admitido")
    if not credentials:
        raise HTTPException(401, "Credenciales de cliente requeridas", headers={"WWW-Authenticate": "Basic"})
    install_id = await db.scalar(select(CompanyAppInstall.id).where(
        CompanyAppInstall.oauth_client_id == credentials.username
    ))
    if not install_id:
        raise HTTPException(401, "Credenciales inválidas")
    install, _ = await active_install(db, install_id)
    if not verify_api_key(credentials.password, install.oauth_client_secret_hash):
        raise HTTPException(401, "Credenciales inválidas")
    granted = set(install.granted_scopes or [])
    requested = set(scope.split()) if scope else granted
    if not requested.issubset(granted):
        raise HTTPException(403, "Permisos no concedidos")
    now = datetime.now(timezone.utc)
    claims = {"sub": str(install.id), "aud": AUDIENCE, "iat": now, "exp": now + timedelta(seconds=TOKEN_SECONDS),
              "jti": str(uuid4()), "version": install.installed_version, "scope": sorted(requested),
              "generation": credential_generation(install.oauth_client_secret_hash)}
    access = jwt.encode(claims, settings.SECRET_KEY, algorithm="HS256")
    return {"access_token": access, "token_type": "Bearer", "expires_in": TOKEN_SECONDS,
            "scope": " ".join(sorted(requested))}


async def require_catalog_access(credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
                                 db: AsyncSession = Depends(get_db)):
    if not credentials:
        raise HTTPException(401, "Token requerido")
    try:
        claims = jwt.decode(credentials.credentials, settings.SECRET_KEY, algorithms=["HS256"], audience=AUDIENCE,
                            options={"require": ["sub", "exp", "iat", "jti", "version", "generation"]})
        install_id = UUID(claims["sub"])
    except (jwt.PyJWTError, ValueError, KeyError):
        raise HTTPException(401, "Token inválido o vencido")
    install, app = await active_install(db, install_id)
    if (claims["version"] != install.installed_version or
            not hmac.compare_digest(str(claims["generation"]), credential_generation(install.oauth_client_secret_hash))):
        raise HTTPException(401, "Credenciales revocadas")
    if "products:read" not in claims.get("scope", []) or "products:read" not in (install.granted_scopes or []):
        raise HTTPException(403, "Falta permiso products:read")
    return install


@router.get("/v1/products")
@limiter.limit("120/minute")
async def list_products(request: Request, after: UUID | None = None, limit: int = Query(50, ge=1, le=100),
                        install: CompanyAppInstall = Depends(require_catalog_access),
                        db: AsyncSession = Depends(get_db)):
    return await catalog_page(db, install.company_id, after, limit)


@router.get("/sandbox/v1/products")
@limiter.limit("120/minute")
async def sandbox_products(request: Request, after: UUID | None = None, limit: int = Query(50, ge=1, le=100),
                           credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
                           db: AsyncSession = Depends(get_db)):
    if not credentials:
        raise HTTPException(401, "Token de prueba requerido")
    company_id = await sandbox_company(db, credentials.credentials)
    return await catalog_page(db, company_id, after, limit)
