"""Verify invoice authorization through signed HTTP requests and real users."""
import asyncio
import json
import os
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from urllib.parse import urlsplit
from uuid import uuid4

import pytest
from fastapi import FastAPI
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.invoices import router
from app.api.v1.endpoints.users import create_user, update_user, delete_user, router as users_router
from app.api.v1.endpoints.roles import update_role
from app.schemas.role import RoleUpdate
from app.api.v1.endpoints.roles import router as roles_router
from app.core.auth import create_access_token
from app.core.database import get_db
from app.models.branch import Branch
from app.models.client import Client
from app.models.company import Company
from app.models.invoice import Invoice, InvoiceItem, InvoicePayment, InvoiceType
from app.models.role import Role
from app.models.supplier import Supplier
from app.models.user import User
from app.schemas.user import UserCreate, UserUpdate


def test_invoice_http_authentication_and_tenant_permissions():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise(url))


async def _get(app, url, headers=None):
    """Send a GET through the ASGI stack without an extra HTTP client dependency."""
    parsed = urlsplit(url)
    messages = []

    async def receive():
        return {"type": "http.request", "body": b"", "more_body": False}

    async def send(message):
        messages.append(message)

    await app({
        "type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
        "http_version": "1.1", "method": "GET", "scheme": "http",
        "path": parsed.path, "raw_path": parsed.path.encode(), "query_string": parsed.query.encode(),
        "root_path": "", "server": ("test", 80), "client": ("127.0.0.1", 12345),
        "headers": [(key.lower().encode(), value.encode()) for key, value in (headers or {}).items()],
    }, receive, send)
    status = next(message["status"] for message in messages if message["type"] == "http.response.start")
    body = b"".join(message.get("body", b"") for message in messages if message["type"] == "http.response.body")
    return status, json.loads(body)


async def _exercise(url):
    schema = f"invoice_http_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    app = FastAPI()
    app.include_router(router, prefix="/invoices")
    app.include_router(roles_router, prefix="/roles")
    app.include_router(users_router, prefix="/users")

    async def database():
        async with sessions() as db:
            yield db

    app.dependency_overrides[get_db] = database
    company, other = uuid4(), uuid4()
    invoice_ids = {(tenant, kind): uuid4() for tenant in (company, other) for kind in InvoiceType}
    sales_role, inventory_role, foreign_role = uuid4(), uuid4(), uuid4()
    manager_role, admin_role, admin_user, inactive_role = uuid4(), uuid4(), uuid4(), uuid4()
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for field in (Invoice.type, Invoice.status):
                await conn.run_sync(field.type.create)
            for model in (Company, Role, User, Branch, Client, Supplier, Invoice, InvoiceItem, InvoicePayment):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add_all([Company(id=company, name="Empresa A"), Company(id=other, name="Empresa B")])
            db.add_all([Role(id=sales_role, name="Ventas", permissions={"manage_sales": True}),
                        Role(id=inventory_role, name="Inventario", permissions={"manage_inventory": True}),
                        Role(id=manager_role, name="Usuarios", company_id=company, permissions={"manage_users": True}),
                        Role(id=admin_role, name="Administrador", company_id=company, permissions={"all": True}),
                        Role(id=inactive_role, name="Inactivo", company_id=company, is_active=False, permissions={"all": True}),
                        Role(id=foreign_role, name="Ajeno", company_id=other, permissions={"all": True})])
            db.add_all([
                User(email="sales@example.com", hashed_password="unused", company_id=company, role_id=sales_role),
                User(email="inventory@example.com", hashed_password="unused", company_id=company, role_id=inventory_role),
                User(email="other@example.com", hashed_password="unused", company_id=other, role_id=sales_role),
                User(email="platform@example.com", hashed_password="unused", is_superuser=True),
                User(email="unassigned@example.com", hashed_password="unused", company_id=company),
                User(email="platform-tenant@example.com", hashed_password="unused", company_id=company, is_superuser=True),
                User(email="invalid-role@example.com", hashed_password="unused", company_id=company, role_id=foreign_role),
                User(id=admin_user, email="admin@example.com", hashed_password="unused", company_id=company, role_id=admin_role),
                User(email="manager@example.com", hashed_password="unused", company_id=company, role_id=manager_role),
                User(email="inactive-role@example.com", hashed_password="unused", company_id=company, role_id=inactive_role),
            ])
            db.add_all([Invoice(id=id_, company_id=tenant, type=kind, number=kind.value,
                                issue_date=datetime.now(timezone.utc))
                        for (tenant, kind), id_ in invoice_ids.items()])

        def bearer(email, **claims):
            token = create_access_token({"sub": email, **claims})
            return {"Authorization": f"Bearer {token}"}

        async with sessions() as db:
            with pytest.raises(HTTPException) as error:
                await create_user(
                    db=db, user_in=UserCreate(email="new@example.com", password="unused", role_id=foreign_role),
                    current_user=SimpleNamespace(id=uuid4(), company_id=company), _plan=None,
                )
            assert error.value.status_code == 404
            with pytest.raises(HTTPException) as error:
                await create_user(db=db, user_in=UserCreate(email="new@example.com", password="unused", role_id=inactive_role),
                                  current_user=SimpleNamespace(id=uuid4(), company_id=company), _plan=None)
            assert error.value.status_code == 404
            manager = SimpleNamespace(id=uuid4(), company_id=company, is_superuser=False,
                                      role=SimpleNamespace(permissions={"manage_users": True}))
            for operation in (
                lambda: create_user(db=db, user_in=UserCreate(email="new@example.com", password="unused", role_id=admin_role),
                                    current_user=manager, _plan=None),
                lambda: update_user(db=db, user_id=admin_user, user_in=UserUpdate(password="unused"), current_user=manager),
                lambda: delete_user(db=db, user_id=admin_user, current_user=manager),
            ):
                with pytest.raises(HTTPException) as error:
                    await operation()
                assert error.value.status_code == 403

        async with sessions() as db:
            with pytest.raises(HTTPException) as error:
                await update_role(db=db, role_id=manager_role, role_in=RoleUpdate(name="ADMINISTRADOR"),
                                  current_user=SimpleNamespace(company_id=company, is_superuser=False, role=SimpleNamespace(permissions={"all": True})))
            assert error.value.status_code == 400

        status, users = await _get(app, "/users/", bearer("manager@example.com"))
        assert status == 200
        emails = {user["email"] for user in users}
        assert "unassigned@example.com" in emails
        assert "platform-tenant@example.com" not in emails
        assert (await _get(app, "/invoices/"))[0] == 401
        assert (await _get(app, "/invoices/", {"Authorization": "Bearer invalid"}))[0] == 401
        assert (await _get(app, "/roles/", bearer("manager@example.com")))[0] == 403
        for claims in ({"type": "reset"}, {"type": "mfa_challenge"}, {"scope": "storefront"},
                       {"scope": "impersonation", "auth_version": 0}):
            assert (await _get(app, "/invoices/", bearer("sales@example.com", **claims)))[0] == 401
        assert (await _get(app, "/invoices/", bearer("sales@example.com", auth_version="invalid")))[0] == 401
        expired = create_access_token({"sub": "sales@example.com"}, timedelta(seconds=-1))
        assert (await _get(app, "/invoices/", {"Authorization": f"Bearer {expired}"}))[0] == 401
        for email, tenant, kind in (("sales@example.com", company, InvoiceType.SALE),
                                    ("inventory@example.com", company, InvoiceType.PURCHASE),
                                    ("other@example.com", other, InvoiceType.SALE)):
            status, rows = await _get(app, "/invoices/", bearer(email))
            assert status == 200
            assert [row["id"] for row in rows] == [str(invoice_ids[tenant, kind])]
        status, page = await _get(app, "/invoices/?skip=0&limit=1", bearer("sales@example.com"))
        assert status == 200 and [row["id"] for row in page] == [str(invoice_ids[company, InvoiceType.SALE])]
        assert (await _get(app, "/invoices/?skip=-1", bearer("sales@example.com")))[0] == 422
        assert (await _get(app, "/invoices/?limit=501", bearer("sales@example.com")))[0] == 422
        sales = bearer("sales@example.com")
        assert (await _get(app, "/invoices/?type=PURCHASE", sales))[0] == 403
        assert (await _get(app, f"/invoices/{invoice_ids[company, InvoiceType.PURCHASE]}", sales))[0] == 403
        assert (await _get(app, f"/invoices/{invoice_ids[other, InvoiceType.SALE]}", sales))[0] == 404
        assert (await _get(app, "/invoices/", bearer("platform@example.com")))[0] == 403
        assert (await _get(app, "/invoices/", bearer("invalid-role@example.com")))[0] == 403
        assert (await _get(app, "/invoices/", bearer("inactive-role@example.com")))[0] == 403
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
