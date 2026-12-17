"""Signed webhook retries and transaction boundaries on disposable PostgreSQL."""
import asyncio
import hashlib
import hmac
import os
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable
from starlette.requests import Request

from app.main import app  # Register ORM relationships.
from app.api.v1.endpoints.integrations import receive_source_webhook
from app.models.integration import IntegrationSource, IntegrationSyncRun, IntegrationWebhookEvent


def make_request(body, secret):
    signature = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()

    async def receive():
        return {"type": "http.request", "body": body, "more_body": False}

    return Request({"type": "http", "method": "POST", "path": "/",
                    "headers": [(b"x-webhook-signature", signature.encode())]}, receive)


def test_webhook_retries_are_atomic():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(exercise(url))


async def exercise(url):
    schema = "webhook_" + uuid4().hex
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    source_id, company_id = uuid4(), uuid4()
    secret = "test-webhook-secret"
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for model in (IntegrationSource, IntegrationSyncRun, IntegrationWebhookEvent):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
            for index in IntegrationSyncRun.__table__.indexes:
                await conn.run_sync(index.create)
        async with sessions.begin() as db:
            db.add(IntegrationSource(id=source_id, company_id=company_id, name="Prueba",
                                     base_url="https://example.com", credentials={"webhook_secret": secret},
                                     configuration={"webhook": {"enabled": True}}))

        async def send(body, signing_secret=secret):
            async with sessions() as db:
                return await receive_source_webhook(source_id, make_request(body, signing_secret), db)

        body = b'{"id":"evt-1","type":"product.updated"}'
        class FailingCommitSession(AsyncSession):
            async def commit(self):
                raise RuntimeError("simulated commit failure")

        failing_sessions = async_sessionmaker(engine, class_=FailingCommitSession, expire_on_commit=False)
        async with failing_sessions() as db:
            with pytest.raises(RuntimeError, match="simulated commit failure"):
                await receive_source_webhook(source_id, make_request(body, secret), db)
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(IntegrationSyncRun)) == 0
            assert await db.scalar(select(func.count()).select_from(IntegrationWebhookEvent)) == 0
        with pytest.raises(HTTPException) as oversized:
            await send(b"x" * (1024 * 1024 + 1))
        assert oversized.value.status_code == 413
        with pytest.raises(HTTPException) as invalid:
            await send(body, "wrong")
        assert invalid.value.status_code in (401, 403)
        results = await asyncio.gather(send(body), send(body))
        assert sorted(result["duplicate"] for result in results) == [False, True]
        assert all(result["status"] == "QUEUED" for result in results)
        with pytest.raises(HTTPException) as conflict:
            await send(b'{"id":"evt-1","type":"inventory.updated"}')
        assert conflict.value.status_code == 409
        coalesced = await send(b'{"id":"evt-2","type":"product.updated"}')
        assert coalesced["status"] == "COALESCED"
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(IntegrationSyncRun)) == 1
            events = (await db.execute(select(IntegrationWebhookEvent))).scalars().all()
            assert len(events) == 2
            assert next(e for e in events if e.event_key == "evt-1").sync_run_id is not None
            assert next(e for e in events if e.event_key == "evt-2").status == "COALESCED"
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
