"""Opt-in PostgreSQL persistence test for late storefront payment callbacks."""

import asyncio
import os
import uuid
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.storefront import _apply_gateway_payment_status
from app.models.sale import Sale, SaleStatus
from app.models.storefront import StorefrontOrder


def test_postgres_late_approval_does_not_reopen_expired_order():
    """Run the real transition helper against an isolated PostgreSQL schema.

    Set LUMEFY_TEST_DATABASE_URL to a disposable PostgreSQL database. The test
    creates and drops a private schema and only provisions the two model tables
    required for this terminal-state transition.
    """
    asyncio.run(_run_postgres_late_approval_does_not_reopen_expired_order())


async def _run_postgres_late_approval_does_not_reopen_expired_order():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"storefront_late_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    try:
        async with admin.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    finally:
        await admin.dispose()

    engine = create_async_engine(
        url,
        connect_args={"server_settings": {"search_path": schema}},
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as conn:
            await conn.execute(
                text("CREATE TYPE salestatus AS ENUM ('QUOTE', 'DRAFT', 'CONFIRMED', 'PICKING', 'PACKING', 'DISPATCHED', 'DELIVERED', 'COMPLETED', 'CANCELLED')")
            )
            await conn.run_sync(
                lambda sync: sync.execute(
                    CreateTable(Sale.__table__, include_foreign_key_constraints=set())
                )
            )
            await conn.run_sync(
                lambda sync: sync.execute(
                    CreateTable(StorefrontOrder.__table__, include_foreign_key_constraints=set())
                )
            )

        company_id, sale_id, store_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        with (
            patch("app.api.v1.endpoints.storefront.log_sale_event", new=AsyncMock()) as audit,
            patch("app.api.v1.endpoints.storefront._send_storefront_payment_status_email", new=AsyncMock()) as email,
        ):
            async with sessions() as db:
                sale = Sale(
                    id=sale_id,
                    company_id=company_id,
                    branch_id=uuid.uuid4(),
                    user_id=uuid.uuid4(),
                    status=SaleStatus.CANCELLED,
                    total=40.0,
                )
                order = StorefrontOrder(
                    id=uuid.uuid4(),
                    company_id=company_id,
                    storefront_id=store_id,
                    sale_id=sale_id,
                    sale=sale,
                    customer_name="Test Buyer",
                    customer_email="buyer@example.test",
                    shipping_line1="Test address",
                    payment_provider="payu",
                    payment_status="expired",
                    currency="COP",
                )
                db.add(order)
                await db.commit()

                assert await _apply_gateway_payment_status(
                    db, order, "payu", "approved", "late-transaction"
                ) == "ignored"
                assert await _apply_gateway_payment_status(
                    db, order, "payu", "approved", "late-transaction"
                ) == "ignored"

                persisted = await db.get(StorefrontOrder, order.id)
                persisted_sale = await db.get(Sale, sale_id)
                assert persisted.payment_status == "expired"
                assert persisted_sale.status == SaleStatus.CANCELLED
                audit.assert_awaited()
                email.assert_not_awaited()
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        try:
            async with cleanup.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            await cleanup.dispose()
