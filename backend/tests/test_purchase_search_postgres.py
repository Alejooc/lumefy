"""Purchase search, pagination and tenant isolation on disposable PostgreSQL."""
import asyncio
import os
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.purchases import read_purchases
from app.models.branch import Branch
from app.models.purchase import PurchaseOrder
from app.models.supplier import Supplier


def test_purchase_search():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(exercise(url))


async def exercise(url):
    schema = f"purchase_search_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company, other, supplier, branch = (uuid4() for _ in range(4))
    user = SimpleNamespace(company_id=company)
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.run_sync(PurchaseOrder.__table__.c.status.type.create)
            for model in (Supplier, Branch, PurchaseOrder):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add(Supplier(id=supplier, company_id=company, name="Proveedor Ágil"))
            db.add(Branch(id=branch, company_id=company, name="Principal QA"))
            for tenant, ref in ((company, "REF_01"), (company, "REF-02"), (other, "REF_01")):
                db.add(PurchaseOrder(id=uuid4(), company_id=tenant, supplier_id=supplier,
                                     branch_id=branch, reference_number=ref))
        async with sessions() as db:
            async def find(search=None, **kwargs):
                return await read_purchases(db=db, skip=0, limit=100, status=None,
                                            search=search, supplier_id=None, current_user=user, **kwargs)
            assert len(await find("proveedor ágil")) == 2
            assert len(await find("principal qa")) == 2
            assert len(await find("REF_01")) == 1
            assert not await find("%")
            page = await read_purchases(db=db, skip=1, limit=1, status="DRAFT",
                                        search=None, supplier_id=None, current_user=user)
            assert len(page) == 1 and page[0].company_id == company
            with pytest.raises(HTTPException) as error:
                await read_purchases(db=db, skip=0, limit=1, status="invalid",
                                     search=None, supplier_id=None, current_user=user)
            assert error.value.status_code == 400
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
