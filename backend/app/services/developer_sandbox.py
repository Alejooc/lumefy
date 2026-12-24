"""Isolated, read-only catalog preview for a developer's unpublished version."""
from datetime import datetime, timedelta, timezone
from uuid import UUID, uuid4

import jwt
from fastapi import HTTPException
from sqlalchemy import select

from app.core.config import settings
from app.models.company import Company
from app.models.developer_marketplace import DeveloperApplication, DeveloperAppVersion, DeveloperOrganization, DeveloperSandbox
from app.models.product import Product

AUDIENCE = "lumefy-developer-sandbox-v1"
TOKEN_SECONDS = 600


async def sandbox_token(db, app, version):
    if ("external_api" not in (version.manifest.get("capabilities") or []) or
            "products:read" not in (version.manifest.get("requested_scopes") or [])):
        raise HTTPException(422, "La versión requiere API externa y permiso de lectura de catálogo")
    # Serialize provisioning per organization, including concurrent requests.
    await db.execute(select(DeveloperOrganization.id).where(
        DeveloperOrganization.id == app.organization_id).with_for_update())
    sandbox = await db.get(DeveloperSandbox, app.organization_id)
    if not sandbox:
        company = Company(name="Entorno de prueba de editor", is_active=False, plan="FREE")
        db.add(company)
        await db.flush()
        sandbox = DeveloperSandbox(organization_id=app.organization_id, company_id=company.id)
        db.add(sandbox)
        db.add(Product(company_id=company.id, name="Producto de prueba", sku="SANDBOX-001",
                       price=100, track_inventory=False))
        await db.flush()
    now = datetime.now(timezone.utc)
    claims = {"aud": AUDIENCE, "sub": str(app.id), "version_id": str(version.id),
              "organization_id": str(app.organization_id), "company_id": str(sandbox.company_id),
              "iat": now, "exp": now + timedelta(seconds=TOKEN_SECONDS), "jti": str(uuid4())}
    token = jwt.encode(claims, settings.SECRET_KEY, algorithm="HS256")
    await db.commit()
    return {"access_token": token, "expires_in": TOKEN_SECONDS,
            "catalog_path": "/api/v1/external-apps/sandbox/v1/products"}


async def sandbox_company(db, token):
    try:
        claims = jwt.decode(token, settings.SECRET_KEY, algorithms=["HS256"], audience=AUDIENCE,
                            options={"require": ["sub", "version_id", "organization_id", "company_id", "exp", "jti"]})
        app_id, version_id = UUID(claims["sub"]), UUID(claims["version_id"])
        org_id, company_id = UUID(claims["organization_id"]), UUID(claims["company_id"])
    except (jwt.PyJWTError, ValueError, KeyError, TypeError):
        raise HTTPException(401, "Token de prueba inválido o vencido")
    row = (await db.execute(select(DeveloperSandbox.company_id, DeveloperAppVersion.manifest).join(
        DeveloperApplication, DeveloperApplication.organization_id == DeveloperSandbox.organization_id
    ).join(DeveloperAppVersion, DeveloperAppVersion.application_id == DeveloperApplication.id).where(
        DeveloperSandbox.organization_id == org_id, DeveloperSandbox.company_id == company_id,
        DeveloperApplication.id == app_id, DeveloperAppVersion.id == version_id))).first()
    if (not row or "external_api" not in (row.manifest.get("capabilities") or []) or
            "products:read" not in (row.manifest.get("requested_scopes") or [])):
        raise HTTPException(401, "Entorno de prueba no disponible")
    return row[0]


async def catalog_page(db, company_id, after, limit):
    query = select(Product).where(Product.company_id == company_id, Product.is_active.is_(True))
    if after:
        query = query.where(Product.id > after)
    rows = list((await db.scalars(query.order_by(Product.id).limit(limit + 1))).all())
    more = len(rows) > limit
    rows = rows[:limit]
    return {"data": [{"id": p.id, "name": p.name, "sku": p.sku, "barcode": p.barcode,
                      "description": p.description, "brand_id": p.brand_id, "price": p.price} for p in rows],
            "next_cursor": str(rows[-1].id) if more else None}
