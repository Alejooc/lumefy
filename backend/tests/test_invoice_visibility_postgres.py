"""Invoice visibility by role and tenant against disposable PostgreSQL."""
import asyncio
import os
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.invoices import get_invoice, list_invoices
from app.models.branch import Branch
from app.models.client import Client
from app.models.invoice import Invoice, InvoiceItem, InvoicePayment, InvoiceType
from app.models.supplier import Supplier


def test_invoice_visibility():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise(url))


async def _exercise(url):
    schema = f"invoice_visibility_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company, other = uuid4(), uuid4()
    ids = {(tenant, kind): uuid4() for tenant in (company, other) for kind in InvoiceType}

    def user(**permissions):
        return SimpleNamespace(company_id=company, is_superuser=False,
                               role=SimpleNamespace(permissions=permissions))

    async def denied(call, status):
        with pytest.raises(HTTPException) as error:
            await call
        assert error.value.status_code == status

    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for field in (Invoice.type, Invoice.status):
                await conn.run_sync(field.type.create)
            for model in (Branch, Client, Supplier, Invoice, InvoiceItem, InvoicePayment):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            for (tenant, kind), id_ in ids.items():
                db.add(Invoice(id=id_, company_id=tenant, type=kind, number=kind.value,
                               issue_date=datetime.now(timezone.utc)))
        async with sessions() as db:
            for permissions, expected in [
                ({"manage_sales": True}, {InvoiceType.SALE}),
                ({"manage_inventory": True}, {InvoiceType.PURCHASE}),
                ({"manage_sales": True, "manage_inventory": True}, set(InvoiceType)),
                ({"manage_company": True}, set(InvoiceType)),
                ({"all": True}, set(InvoiceType)),
            ]:
                rows = await list_invoices(db=db, type=None, status=None, current_user=user(**permissions))
                assert {row.type for row in rows} == expected
                assert all(row.company_id == company for row in rows)
            sales = user(manage_sales=True)
            await denied(list_invoices(db=db, type=None, status=None, current_user=user()), 403)
            await denied(list_invoices(db=db, type="PURCHASE", status=None, current_user=sales), 403)
            await denied(list_invoices(db=db, type="invalid", status=None, current_user=sales), 400)
            await denied(list_invoices(db=db, type=None, status="invalid", current_user=sales), 400)
            rows = await list_invoices(db=db, type="sale", status="draft", current_user=sales)
            assert [row.id for row in rows] == [ids[company, InvoiceType.SALE]]
            rows = await list_invoices(db=db, type=None, status=None, search="saLe", current_user=sales)
            assert [row.id for row in rows] == [ids[company, InvoiceType.SALE]]
            assert not await list_invoices(db=db, type=None, status=None, search="%", current_user=sales)
            assert not await list_invoices(db=db, type=None, status=None, search="purchase", current_user=sales)
            await denied(get_invoice(ids[other, InvoiceType.SALE], db, sales), 404)
            await denied(get_invoice(ids[company, InvoiceType.PURCHASE], db, sales), 403)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
