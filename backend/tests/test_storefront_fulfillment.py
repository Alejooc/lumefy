import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.models.branch import Branch
from app.models.warehouse import Warehouse

from app.services.storefront_fulfillment import (
    resolve_default_user_for_company, resolve_storefront_fulfillment_warehouse,
)


def test_fulfillment_lookup_preserves_query_count_and_tenant_scope():
    async def exercise():
        db = SimpleNamespace(scalar=AsyncMock(return_value="warehouse"))
        store = SimpleNamespace(company_id=uuid4(), fulfillment_warehouse_id=uuid4())
        assert await resolve_storefront_fulfillment_warehouse(db, store) == "warehouse"
        db.scalar.assert_awaited_once()
        sql = str(db.scalar.await_args.args[0])
        assert "branches.company_id" in sql and "warehouses.allows_ecommerce" in sql
        store.fulfillment_warehouse_id = None
        with pytest.raises(HTTPException) as error:
            await resolve_storefront_fulfillment_warehouse(db, store)
        assert error.value.status_code == 400
        db.scalar.assert_awaited_once()

    asyncio.run(exercise())


def test_default_user_lookup_uses_one_tenant_scoped_query():
    async def exercise():
        result = Mock()
        result.scalars.return_value.first.return_value = "user"
        db = SimpleNamespace(execute=AsyncMock(return_value=result))
        assert await resolve_default_user_for_company(db, uuid4()) == "user"
        db.execute.assert_awaited_once()
        sql = str(db.execute.await_args.args[0])
        assert "users.company_id" in sql and "ORDER BY users.created_at" in sql

    asyncio.run(exercise())


def test_fulfillment_postgres_query_cost_and_isolation():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    async def exercise():
        schema = f"fulfillment_{uuid4().hex}"
        engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        company, branch, warehouse = uuid4(), uuid4(), uuid4()
        try:
            async with engine.begin() as conn:
                await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
                for model in (Branch, Warehouse):
                    await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
            async with sessions.begin() as db:
                db.add(Branch(id=branch, name="Sucursal", company_id=company))
                db.add(Warehouse(id=warehouse, branch_id=branch, name="Bodega", code="A",
                                 allows_ecommerce=True, company_id=company))
            queries = []
            def count_query(conn, cursor, statement, parameters, context, executemany):
                queries.append(statement)
            event.listen(engine.sync_engine, "before_cursor_execute", count_query)
            async with sessions() as db:
                store = SimpleNamespace(company_id=company, fulfillment_warehouse_id=warehouse)
                assert (await resolve_storefront_fulfillment_warehouse(db, store)).id == warehouse
                assert len(queries) == 1
                store.company_id = uuid4()
                with pytest.raises(HTTPException) as error:
                    await resolve_storefront_fulfillment_warehouse(db, store)
                assert error.value.status_code == 400
                assert len(queries) == 2
            event.remove(engine.sync_engine, "before_cursor_execute", count_query)
        finally:
            async with engine.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
            await engine.dispose()

    asyncio.run(exercise())
