"""PostgreSQL query measurement for a simulated two-product catalog batch."""

import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

import pytest
from sqlalchemy import event, func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.models.integration import IntegrationRecordLink
from app.models.product import Product
from app.models.outbox_event import OutboxEvent
from app.services.integration_service import _sync_products
from sqlalchemy.schema import CreateTable


def test_postgres_catalog_batch_query_count_and_output():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise_catalog_batch(url))


async def _exercise_catalog_batch(url: str):
    schema = "integration_catalog_batch_" + uuid4().hex
    admin = create_async_engine(url)
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()

    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    statements: list[str] = []

    def capture_sql(_conn, _cursor, statement, _parameters, _context, _executemany):
        statements.append(statement.lstrip().split(None, 1)[0].upper())

    event.listen(engine.sync_engine, "before_cursor_execute", capture_sql)
    try:
        async with engine.begin() as conn:
            # This coordinator needs only these two mapped tables. Generate
            # their columns from ORM metadata but omit unrelated tenant FKs.
            for table in (Product.__table__, IntegrationRecordLink.__table__, OutboxEvent.__table__):
                await conn.execute(CreateTable(table, include_foreign_key_constraints=[]))

        async with sessions() as db:
            source_id, company_id = uuid4(), uuid4()
            source = SimpleNamespace(id=source_id, company_id=company_id, configuration={})
            run = SimpleNamespace(products_processed=0, products_created=0, products_updated=0, items_failed=0)
            rows = [
                {"id": "odd-product-1", "name": "Synthetic one", "sku": "ODD-1"},
                {"id": "odd-product-2", "name": "Synthetic two", "sku": "ODD-2"},
            ]
            start = len(statements)
            with patch(
                "app.services.integration_service._fetch_entity",
                new=AsyncMock(return_value=rows),
            ):
                products, variants, inventory = await _sync_products(db, source, run)
            batch_statements = statements[start:]
            products_created = run.products_created
            product_names = sorted({product.name for product in products.values()})
            assert product_names == ["Synthetic one", "Synthetic two"]
            assert variants == {}
            assert inventory == []
            assert run.products_processed == run.products_created == 2
            assert run.products_updated == run.items_failed == 0
            assert await db.scalar(
                select(func.count()).select_from(Product).where(Product.company_id == company_id)
            ) == 2
            assert await db.scalar(
                select(func.count()).select_from(IntegrationRecordLink).where(
                    IntegrationRecordLink.source_id == source_id,
                    IntegrationRecordLink.entity_type == "product",
                )
            ) == 2
            assert products_created == 2
            # Guard against accidental per-row query explosions while keeping
            # the observation useful if unrelated SQL is added to the flow.
            assert len(batch_statements) <= 16
            print(
                f"catalog_batch_products=2 sql_statements={len(batch_statements)} "
                f"selects={batch_statements.count('SELECT')} "
                f"inserts={batch_statements.count('INSERT')}"
            )
            await db.rollback()

        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Product)) == 0
            assert await db.scalar(select(func.count()).select_from(IntegrationRecordLink)) == 0
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", capture_sql)
        await engine.dispose()
        admin = create_async_engine(url)
        async with admin.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await admin.dispose()
