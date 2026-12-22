"""Opt-in PostgreSQL race coverage for tenant plan quotas."""
import asyncio
import os
import uuid
from types import SimpleNamespace

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.plan_limits import PlanLimitChecker
from app.models.product import Product


def test_postgres_serializes_concurrent_product_quota_checks():
    asyncio.run(_test_postgres_serializes_concurrent_product_quota_checks())


async def _test_postgres_serializes_concurrent_product_quota_checks():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"plan_quota_{uuid.uuid4().hex}"
    admin_engine = create_async_engine(url)
    async with admin_engine.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin_engine.dispose()

    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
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
                CREATE TABLE products (
                    id uuid PRIMARY KEY, company_id uuid, is_active boolean
                )
            """))

        company_id = uuid.uuid4()
        async with engine.begin() as conn:
            await conn.execute(text("""
                INSERT INTO companies (id, name, plan, subscription_status, is_active)
                VALUES (:id, 'Quota tenant', 'PRO', 'ACTIVE', true)
            """), {"id": company_id})
            await conn.execute(text("""
                INSERT INTO plans (id, name, code, limits, is_active)
                VALUES (:id, 'Pro', 'PRO', '{"products": 1}', true)
            """), {"id": uuid.uuid4()})

        gate = asyncio.Barrier(2)
        checker = PlanLimitChecker(resource="products", count_model=Product)
        user = SimpleNamespace(is_superuser=False, company_id=company_id)

        async def create_if_allowed():
            async with sessions() as db:
                await gate.wait()
                remaining = await checker.capacity_remaining(user, db)
                if remaining:
                    await db.execute(text("""
                        INSERT INTO products (id, company_id, is_active)
                        VALUES (:id, :company_id, true)
                    """), {"id": uuid.uuid4(), "company_id": company_id})
                await db.commit()
                return remaining

        remaining_slots = await asyncio.wait_for(
            asyncio.gather(create_if_allowed(), create_if_allowed()), timeout=20
        )
        assert sorted(remaining_slots) == [0, 1]
        async with engine.connect() as conn:
            product_count = await conn.scalar(text("SELECT count(*) FROM products"))
        assert product_count == 1
    finally:
        await engine.dispose()
        cleanup_engine = create_async_engine(url)
        async with cleanup_engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await cleanup_engine.dispose()
