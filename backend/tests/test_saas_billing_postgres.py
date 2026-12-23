"""Opt-in PostgreSQL concurrency coverage for manual SaaS billing.

Set LUMEFY_TEST_DATABASE_URL to a disposable PostgreSQL database. Tests use a
unique private schema and invoke the real billing endpoint functions.
"""
import asyncio
import os
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1.endpoints.admin import create_company_billing_record, verify_billing_record
from app.models.saas_billing import SaaSBillingRecord
from app.services.saas_collections import saas_collections
from app.schemas.saas_billing import SaaSBillingRecordCreate, SaaSBillingVerification


def test_postgres_saas_billing_create_and_approval_are_concurrency_safe():
    asyncio.run(_run_postgres_saas_billing_create_and_approval_are_concurrency_safe())


async def _run_postgres_saas_billing_create_and_approval_are_concurrency_safe():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"saas_bill_{uuid.uuid4().hex}"
    admin_engine = create_async_engine(url)
    async with admin_engine.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin_engine.dispose()

    engine = create_async_engine(
        url, connect_args={"server_settings": {"search_path": schema}}
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as conn:
            await conn.execute(text("""
                CREATE TABLE companies (
                    id uuid PRIMARY KEY, created_at timestamp, updated_at timestamp,
                    is_active boolean, created_by_id uuid, updated_by_id uuid,
                    company_id uuid, name varchar, tax_id varchar, address varchar,
                    phone varchar, email varchar, website varchar, currency varchar,
                    currency_symbol varchar, logo_url varchar, plan varchar,
                    valid_until varchar, subscription_status varchar,
                    timezone varchar NOT NULL DEFAULT 'America/Bogota'
                )
            """))
            await conn.execute(text("CREATE TABLE users (id uuid PRIMARY KEY)"))
            await conn.execute(text("""
                CREATE TABLE plans (
                    id uuid PRIMARY KEY, created_at timestamp, updated_at timestamp,
                    is_active boolean, created_by_id uuid, updated_by_id uuid,
                    company_id uuid, name varchar, code varchar UNIQUE, description varchar,
                    price float, currency varchar, duration_days integer, button_text varchar,
                    features json, limits json, is_public boolean
                )
            """))
            await conn.execute(text("""
                CREATE TABLE saas_billing_records (
                    id uuid PRIMARY KEY, created_at timestamp, updated_at timestamp,
                    is_active boolean, created_by_id uuid, updated_by_id uuid,
                    company_id uuid NOT NULL REFERENCES companies(id),
                    idempotency_key uuid NOT NULL, payload_hash varchar(64) NOT NULL,
                    plan_code varchar(64) NOT NULL, period_start timestamptz NOT NULL,
                    period_end timestamptz NOT NULL, amount numeric(14,2) NOT NULL,
                    currency varchar(8) NOT NULL, status varchar(20) NOT NULL,
                    payment_method varchar(40), reference varchar(160), proof_url varchar(500),
                    notes text, rejection_reason text, paid_at timestamptz,
                    verified_by_user_id uuid REFERENCES users(id), verified_at timestamptz,
                    CONSTRAINT uq_saas_billing_company_reference UNIQUE(company_id, reference),
                    CONSTRAINT uq_saas_billing_company_idempotency UNIQUE(company_id, idempotency_key)
                )
            """))
            await conn.execute(text("""
                CREATE TABLE audit_logs (
                    id uuid PRIMARY KEY, created_at timestamptz, updated_at timestamptz,
                    is_active boolean, created_by_id uuid, updated_by_id uuid,
                    company_id uuid REFERENCES companies(id), user_id uuid REFERENCES users(id),
                    action varchar, entity_type varchar, entity_id varchar, details json
                )
            """))

        company_id, user_id, key = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        record_id = uuid.uuid4()
        now = datetime.now(timezone.utc)
        billing_in = SaaSBillingRecordCreate(
            idempotency_key=key,
            plan_code="PRO",
            period_start=now,
            period_end=now + timedelta(days=30),
            amount=Decimal("49.00"),
            reference="wire-unique-001",
        )
        current_user = SimpleNamespace(id=user_id)
        async with engine.begin() as conn:
            await conn.execute(text("""
                INSERT INTO companies (id, name, plan, valid_until, subscription_status, is_active)
                VALUES (:id, 'Concurrency tenant', 'FREE', NULL, 'PAST_DUE', false)
            """), {"id": company_id})
            await conn.execute(text("INSERT INTO users (id) VALUES (:id)"), {"id": user_id})
            await conn.execute(text("""
                INSERT INTO plans (id, name, code, price, currency, duration_days, is_active, is_public)
                VALUES (:id, 'Pro', 'PRO', 49, 'USD', 30, true, true)
            """), {"id": uuid.uuid4()})

        gate = asyncio.Barrier(2)

        async def create_attempt():
            async with sessions() as db:
                await gate.wait()
                return await create_company_billing_record(
                    company_id, billing_in, db=db, current_user=current_user
                )

        created = await asyncio.wait_for(
            asyncio.gather(create_attempt(), create_attempt()), timeout=20
        )
        assert created[0].id == created[1].id
        assert created[0].status == "PENDING"
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(SaaSBillingRecord)) == 1
            record_id = created[0].id

        approval_gate = asyncio.Barrier(2)

        async def approve_attempt():
            async with sessions() as db:
                await approval_gate.wait()
                return await verify_billing_record(
                    record_id,
                    SaaSBillingVerification(status="PAID", reference="wire-unique-001"),
                    db=db,
                    current_user=current_user,
                )

        approved = await asyncio.wait_for(
            asyncio.gather(approve_attempt(), approve_attempt()), timeout=20
        )
        assert all(item.status == "PAID" for item in approved)
        async with sessions() as db:
            record = await db.get(SaaSBillingRecord, record_id)
            assert record.status == "PAID"
            collections = await saas_collections(db)
            assert collections["received_by_currency"] == {"USD": "49.00"}
            assert collections["pending_review_by_currency"] == {}
            historical = await saas_collections(db, datetime(2000, 12, 1, tzinfo=timezone.utc))
            assert historical["received_by_currency"] == {}
            assert historical["period_end"].startswith("2001-01-01")
            assert await db.scalar(select(func.count()).select_from(SaaSBillingRecord)) == 1
            renewal_events = await db.scalar(
                text("SELECT count(*) FROM audit_logs WHERE action = 'SAAS_SUBSCRIPTION_RENEWED'")
            )
            assert renewal_events == 1
            company = await db.execute(text("SELECT plan, subscription_status, is_active FROM companies WHERE id=:id"), {"id": company_id})
            assert company.one() == ("PRO", "ACTIVE", True)
            valid_until = await db.scalar(text("SELECT valid_until FROM companies WHERE id=:id"), {"id": company_id})
            assert datetime.fromisoformat(valid_until).astimezone(timezone.utc) == billing_in.period_end
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        async with cleanup.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await cleanup.dispose()
