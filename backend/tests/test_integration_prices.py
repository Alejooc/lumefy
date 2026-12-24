import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.models.integration import IntegrationProductPrice
from app.services.integration_prices import upsert_external_price_snapshot


def test_empty_snapshot_does_not_query():
    db = SimpleNamespace(scalar=AsyncMock())
    asyncio.run(upsert_external_price_snapshot(
        db, None, entity_type="product", external_id="1", product=None,
        variant=None, external_price=None, external_cost=None))
    db.scalar.assert_not_awaited()


def test_snapshot_insert_update_query_cost():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise(url))


async def _exercise(url):
    schema = f"price_snapshot_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    source = SimpleNamespace(id=uuid4(), company_id=uuid4(), configuration={"currency": "cop"})
    product = SimpleNamespace(id=uuid4(), price=100)
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.execute(CreateTable(IntegrationProductPrice.__table__, include_foreign_key_constraints=[]))
        statements = []
        def count_query(conn, cursor, statement, parameters, context, executemany):
            statements.append(statement)
        event.listen(engine.sync_engine, "before_cursor_execute", count_query)
        for value in (70, 80):
            statements.clear()
            async with sessions.begin() as db:
                await upsert_external_price_snapshot(
                    db, source, entity_type="product", external_id="external",
                    product=product, variant=None, external_price=value, external_cost=40)
            assert sum(statement.lstrip().upper().startswith("SELECT") for statement in statements) == 1
        async with sessions() as db:
            snapshots = (await db.scalars(select(IntegrationProductPrice))).all()
            assert len(snapshots) == 1
            assert (snapshots[0].external_price, snapshots[0].external_cost, snapshots[0].currency) == (80, 40, "COP")
            assert snapshots[0].company_id == source.company_id
            assert product.price == 100
        source_without_currency = SimpleNamespace(id=uuid4(), company_id=source.company_id, configuration={})
        async with sessions.begin() as db:
            await upsert_external_price_snapshot(
                db, source_without_currency, entity_type="product", external_id="unknown-currency",
                product=product, variant=None, external_price=90, external_cost=None,
            )
        async with sessions() as db:
            snapshot = await db.scalar(select(IntegrationProductPrice).where(
                IntegrationProductPrice.external_id == "unknown-currency"
            ))
            assert snapshot.currency is None
        event.remove(engine.sync_engine, "before_cursor_execute", count_query)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
