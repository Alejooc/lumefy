"""PostgreSQL integration coverage for the audit-only late-payment resolution."""

import asyncio
import os
import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.storefront import resolve_late_payment_alert
from app.models.audit import AuditLog
from app.schemas.storefront import StorefrontLatePaymentResolutionRequest


def test_late_payment_resolution_note_is_trimmed_and_cannot_be_whitespace():
    assert StorefrontLatePaymentResolutionRequest(note="  Verificado con proveedor.  ").note == "Verificado con proveedor."
    with pytest.raises(ValidationError):
        StorefrontLatePaymentResolutionRequest(note="                ")


def test_postgres_late_payment_resolution_is_audited_idempotent_and_tenant_scoped():
    asyncio.run(_run_resolution_scenarios())


async def _run_resolution_scenarios():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"late_payment_resolve_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    try:
        async with admin.begin() as connection:
            await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    finally:
        await admin.dispose()

    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company_id, other_company_id = uuid.uuid4(), uuid.uuid4()
    actor_id, event_id, sale_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    try:
        async with engine.begin() as connection:
            await connection.run_sync(
                lambda sync: sync.execute(CreateTable(AuditLog.__table__, include_foreign_key_constraints=set()))
            )

        async with sessions() as db:
            source = AuditLog(
                id=event_id,
                company_id=company_id,
                action="PAYMENT_STATUS_IGNORED",
                entity_type="Sale",
                entity_id=str(sale_id),
                details={"provider": "wompi", "metadata": {"received": "approved", "current": "expired"}},
            )
            db.add(source)
            await db.commit()
            actor = SimpleNamespace(company_id=company_id, id=actor_id)
            payload = StorefrontLatePaymentResolutionRequest(note="Verificado con proveedor; remitido a revisión comercial.")

            first = await resolve_late_payment_alert(event_id, payload, db, actor)
            second = await resolve_late_payment_alert(event_id, payload, db, actor)
            assert first["resolved"] is True
            assert second["resolution_event_id"] == first["resolution_event_id"]
            assert second["note"] == payload.note

            event_count = await db.scalar(select(func.count()).select_from(AuditLog))
            assert event_count == 2
            unchanged_source = await db.get(AuditLog, event_id)
            assert unchanged_source.action == "PAYMENT_STATUS_IGNORED"
            assert unchanged_source.details["metadata"]["current"] == "expired"

            other_actor = SimpleNamespace(company_id=other_company_id, id=uuid.uuid4())
            with pytest.raises(HTTPException) as error:
                await resolve_late_payment_alert(event_id, payload, db, other_actor)
            assert error.value.status_code == 404
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        try:
            async with cleanup.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            await cleanup.dispose()
