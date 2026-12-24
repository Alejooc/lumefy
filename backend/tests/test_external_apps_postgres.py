import asyncio
import base64
import json
import os
from datetime import datetime
from urllib.parse import urlencode
from uuid import uuid4

import pytest
from fastapi import FastAPI
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.external_apps import router
from app.core.app_security import hash_api_key
from app.core.database import get_db
from app.core.rate_limit import limiter
from app.models.app_definition import AppDefinition
from app.models.app_webhook_delivery import AppWebhookDelivery
from app.models.company_app_install import CompanyAppInstall
from app.models.developer_marketplace import DeveloperApplication, DeveloperAppVersion
from app.models.outbox_event import OutboxEvent
from app.models.product import Product
from app.services.external_app_events import deliver_pending_product_webhooks, queue_product_webhooks


async def request(app, method, path, *, basic=None, bearer=None, data=None):
    headers = [(b"content-type", b"application/x-www-form-urlencoded")]
    if basic:
        headers.append((b"authorization", b"Basic " + base64.b64encode(":".join(basic).encode())))
    if bearer:
        headers.append((b"authorization", ("Bearer " + bearer).encode()))
    messages = []
    async def receive():
        return {"type": "http.request", "body": urlencode(data or {}).encode(), "more_body": False}
    async def send(message):
        messages.append(message)
    await app({"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": method,
        "scheme": "http", "path": path, "raw_path": path.encode(), "query_string": b"", "root_path": "",
        "server": ("test", 80), "client": ("127.0.0.1", 12345), "headers": headers}, receive, send)
    status = next(m["status"] for m in messages if m["type"] == "http.response.start")
    body = b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body")
    return status, json.loads(body)


def test_external_catalog_tokens_and_webhook_retries(tmp_path):
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(exercise(url))


async def exercise(url):
    schema = "external_app_" + uuid4().hex
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    app = FastAPI()
    app.state.limiter = limiter
    app.include_router(router, prefix="/external-apps")
    async def database():
        async with sessions() as db:
            yield db
    app.dependency_overrides[get_db] = database
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for model in (AppDefinition, CompanyAppInstall, DeveloperApplication, DeveloperAppVersion,
                          Product, OutboxEvent, AppWebhookDelivery):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        company, other = uuid4(), uuid4()
        async with sessions() as db:
            definition = AppDefinition(slug="test-app", name="App", version="1.0.0",
                requested_scopes=["products:read"], capabilities=["external_api", "webhooks"],
                default_config={"events_url": "https://example.test/events"})
            db.add(definition)
            await db.flush()
            install = CompanyAppInstall(company_id=company, app_id=definition.id, is_enabled=True,
                installed_version="1.0.0", granted_scopes=["products:read"], oauth_client_id="client",
                oauth_client_secret_hash=hash_api_key("secret"), webhook_secret="webhook-secret")
            db.add_all([install, Product(company_id=company, name="Producto A"),
                        Product(company_id=other, name="Producto B")])
            await db.commit()
            product = await db.scalar(select(Product).where(Product.company_id == company))
            event = OutboxEvent(company_id=company, event_type="product.changed", aggregate_type="product",
                aggregate_id=product.id, idempotency_key="test-event", payload={"operation": "updated"})
            db.add(event)
            await db.commit()
            await queue_product_webhooks(db, event)
            await db.commit()
            await queue_product_webhooks(db, event)
            await db.commit()
            deliveries = (await db.scalars(select(AppWebhookDelivery))).all()
            assert len(deliveries) == 1 and deliveries[0].company_id == company
            calls = []
            def post(_url, body, headers):
                calls.append((body, headers))
                return (len(calls) > 1, 200 if len(calls) > 1 else 502, None)
            await deliver_pending_product_webhooks(db, post)
            assert deliveries[0].next_attempt_at and not deliveries[0].success
            deliveries[0].next_attempt_at = datetime.utcnow()
            await db.commit()
            await deliver_pending_product_webhooks(db, post)
            assert deliveries[0].success and deliveries[0].attempt_number == 2
            assert calls[0][1]["X-Lumefy-Event-Id"] == calls[1][1]["X-Lumefy-Event-Id"]
        status, token = await request(app, "POST", "/external-apps/oauth/token", basic=("client", "secret"),
                                     data={"grant_type": "client_credentials", "scope": "products:read"})
        assert status == 200, token
        access = token["access_token"]
        status, response = await request(app, "GET", "/external-apps/v1/products", bearer=access)
        assert status == 200
        assert [p["name"] for p in response["data"]] == ["Producto A"]
        status, _ = await request(app, "POST", "/external-apps/oauth/token", basic=("client", "secret"),
            data={"grant_type": "client_credentials", "scope": "products:write"})
        assert status == 403
        async with sessions.begin() as db:
            definition = await db.get(AppDefinition, definition.id)
            developer = DeveloperApplication(organization_id=uuid4(), slug="test-developer-app", definition_id=definition.id)
            db.add(developer)
            await db.flush()
            db.add_all([
                DeveloperAppVersion(application_id=developer.id, version="1.0.0", status="PUBLISHED",
                    manifest={"capabilities": ["external_api", "webhooks"], "events_url": "https://old.example.test/events"}),
                DeveloperAppVersion(application_id=developer.id, version="2.0.0", status="PUBLISHED",
                    manifest={"capabilities": [], "events_url": "https://new.example.test/events"}),
            ])
            definition.capabilities = []
            definition.default_config = {"events_url": "https://new.example.test/events"}
            event = OutboxEvent(company_id=company, event_type="product.changed", aggregate_type="product",
                aggregate_id=product.id, idempotency_key="versioned-event", payload={"operation": "updated"})
            db.add(event)
            await db.flush()
            await queue_product_webhooks(db, event)
        status, _ = await request(app, "GET", "/external-apps/v1/products", bearer=access)
        assert status == 200
        async with sessions.begin() as db:
            pending = await db.scalar(select(AppWebhookDelivery).where(AppWebhookDelivery.outbox_event_id == event.id))
            assert pending.endpoint == "https://old.example.test/events"
            current = await db.get(CompanyAppInstall, install.id)
            current.installed_version = "2.0.0"
        async with sessions() as db:
            await deliver_pending_product_webhooks(db, post)
            pending = await db.get(AppWebhookDelivery, pending.id)
            assert pending.error_message == "installation_inactive" and len(calls) == 2
        status, _ = await request(app, "GET", "/external-apps/v1/products", bearer=access)
        assert status == 401
        async with sessions.begin() as db:
            current = await db.get(CompanyAppInstall, install.id)
            current.oauth_client_secret_hash = hash_api_key("rotated")
        status, _ = await request(app, "GET", "/external-apps/v1/products", bearer=access)
        assert status == 401
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
