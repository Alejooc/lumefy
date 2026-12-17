"""Compare checkout stock query cost on a disposable PostgreSQL database."""
import asyncio
import os
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import event, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints import storefront  # register ORM relationships
from app.models.branch import Branch
from app.models.inventory import Inventory
from app.models.product import Product
from app.models.warehouse import Warehouse
from app.services.storefront_checkout_inventory import validate_checkout_inventory


def test_checkout_inventory_query_cost_and_isolation():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise(url))


async def _exercise(url):
    schema = f"checkout_stock_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company, branch, warehouse, foreign = [uuid4() for _ in range(4)]
    ids = [uuid4() for _ in range(3)]
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for model in (Branch, Warehouse, Product, Inventory):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add(Branch(id=branch, name="Sucursal", company_id=company))
            db.add(Warehouse(id=warehouse, branch_id=branch, name="Bodega", code="A", company_id=company))
            db.add_all([Product(id=id_, name=f"Producto {i}", company_id=company) for i, id_ in enumerate(ids)])
            db.add(Product(id=foreign, name="Ajeno", company_id=uuid4()))
            db.add_all([Inventory(product_id=id_, branch_id=branch, warehouse_id=warehouse,
                                  company_id=company, quantity=5, reserved_quantity=1) for id_ in ids])

        queries = []
        def count_query(conn, cursor, statement, parameters, context, executemany):
            queries.append(statement)
        event.listen(engine.sync_engine, "before_cursor_execute", count_query)
        rows = [SimpleNamespace(product_id=id_, variant_id=None, quantity=2, title="Producto") for id_ in ids]
        async with sessions() as db:
            # Baseline performed one product and one stock query per line.
            for row in rows:
                await db.execute(select(Product).where(Product.id == row.product_id))
                await db.execute(select(Inventory.quantity, Inventory.reserved_quantity).where(
                    Inventory.product_id == row.product_id, Inventory.warehouse_id == warehouse,
                    Inventory.variant_id.is_(None)))
            assert len(queries) == 6
            queries.clear()
            await validate_checkout_inventory(db, warehouse, rows)
            assert len(queries) == 2
            queries.clear()
            with pytest.raises(HTTPException, match=""):
                await validate_checkout_inventory(db, warehouse, rows + [rows[0], rows[0]])
            assert len(queries) == 2
            queries.clear()
            with pytest.raises(HTTPException) as error:
                await validate_checkout_inventory(db, warehouse, [
                    SimpleNamespace(product_id=foreign, variant_id=None, quantity=1, title="Ajeno")])
            assert error.value.status_code == 400
            assert len(queries) == 1
        event.remove(engine.sync_engine, "before_cursor_execute", count_query)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
