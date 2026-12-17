import asyncio
import os
import uuid

import pytest
from sqlalchemy import text, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker

from app.api.v1.endpoints.pos import _existing_pos_checkout_response
from app.models.pos_checkout_request import POSCheckoutRequest


def test_postgres_concurrent_pos_retries_allow_one_business_effect():
    """Exercise the endpoint's unique-key gate with two real PostgreSQL transactions.

    Set LUMEFY_TEST_DATABASE_URL to a disposable PostgreSQL database. The test
    creates a private schema, so it doesn't touch application tables/data.
    """
    asyncio.run(_run_postgres_concurrent_pos_retries_allow_one_business_effect())


async def _run_postgres_concurrent_pos_retries_allow_one_business_effect():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    admin = create_async_engine(url)
    schema = f"pos_idem_{uuid.uuid4().hex}"
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()

    engine = create_async_engine(
        url,
        connect_args={"server_settings": {"search_path": schema}},
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    async with engine.begin() as conn:
        await conn.execute(text("CREATE TABLE companies (id uuid PRIMARY KEY)"))
        await conn.execute(text("CREATE TABLE sales (id uuid PRIMARY KEY)"))
        await conn.execute(text("""
            CREATE TABLE pos_checkout_requests (
                id uuid PRIMARY KEY,
                created_at timestamp NOT NULL DEFAULT now(),
                updated_at timestamp NOT NULL DEFAULT now(),
                is_active boolean NOT NULL DEFAULT true,
                created_by_id uuid,
                updated_by_id uuid,
                company_id uuid,
                idempotency_key uuid NOT NULL,
                payload_hash varchar(64) NOT NULL,
                sale_id uuid REFERENCES sales(id),
                response_payload json,
                CONSTRAINT uq_pos_checkout_request_company_key
                    UNIQUE (company_id, idempotency_key)
            )
        """))

    company_id, key = uuid.uuid4(), uuid.uuid4()
    payload_hash = "b" * 64
    sale_id = uuid.uuid4()
    response = {"success": True, "sale_id": str(sale_id), "total": 25.0, "change": 0}
    ready = asyncio.Barrier(2)
    business_effects = []

    async def checkout_attempt():
        async with sessions() as db:
            assert await _existing_pos_checkout_response(db, company_id, key, payload_hash) is None
            await ready.wait()
            request = POSCheckoutRequest(
                company_id=company_id,
                idempotency_key=key,
                payload_hash=payload_hash,
            )
            db.add(request)
            try:
                await db.flush()
            except IntegrityError:
                await db.rollback()
                replay = await _existing_pos_checkout_response(db, company_id, key, payload_hash)
                assert replay == response
                return replay

            # This is the side-effect boundary in pos_checkout: an attempt only
            # gets here after owning the unique idempotency key.
            business_effects.append(sale_id)
            await db.execute(text("INSERT INTO sales (id) VALUES (:id)"), {"id": sale_id})
            request.sale_id = sale_id
            request.response_payload = response
            await db.commit()
            return response

    try:
        results = await asyncio.wait_for(
            asyncio.gather(checkout_attempt(), checkout_attempt()), timeout=15
        )
        assert results == [response, response]
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(POSCheckoutRequest)) == 1
            assert await db.scalar(text("SELECT count(*) FROM sales")) == 1
            assert business_effects == [sale_id]
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        async with cleanup.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await cleanup.dispose()
