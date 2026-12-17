"""Concurrent invoice and account operations against disposable PostgreSQL."""
import asyncio
import os
from datetime import datetime, timezone
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.clients import register_client_payment
from app.api.v1.endpoints.invoices import post_invoice, register_invoice_payment
from app.api.v1.endpoints.suppliers import register_supplier_payment
from app.models.account_ledger import AccountLedger, LedgerType
from app.models.audit import AuditLog
from app.models.client import Client
from app.models.invoice import Invoice, InvoiceItem, InvoicePayment, InvoiceStatus, InvoiceType
from app.models.supplier import Supplier
from app.schemas.account_ledger import PaymentRequest
from app.schemas.invoice import InvoicePaymentCreate


@pytest.mark.parametrize("kind", [InvoiceType.PURCHASE, InvoiceType.SALE])
def test_invoice_and_account_share_balance(kind):
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise_account(url, kind))


async def _exercise_account(url, kind):
    schema = f"invoice_test_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    user = SimpleNamespace(id=uuid4(), company_id=uuid4(), is_superuser=False,
                           role=SimpleNamespace(permissions={"all": True}))
    partner_id, invoice_id = uuid4(), uuid4()
    if kind == InvoiceType.SALE:
        model, direct, key = Client, register_client_payment, "client_id"
    else:
        model, direct, key = Supplier, register_supplier_payment, "supplier_id"

    async def submit(action, **kwargs):
        async with sessions() as db:
            try:
                return await action(db=db, current_user=user, **kwargs)
            except HTTPException as exc:
                assert exc.status_code == 400
                return None

    def pay_invoice(amount):
        return submit(register_invoice_payment, invoice_id=invoice_id,
                      payment_in=InvoicePaymentCreate(amount=amount, method="CASH"))

    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for field in (AccountLedger.partner_type, AccountLedger.type, Invoice.type, Invoice.status):
                await conn.run_sync(field.type.create)
            for table in (Client, Supplier, AccountLedger, Invoice, InvoiceItem, InvoicePayment, AuditLog):
                await conn.execute(CreateTable(table.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add(model(id=partner_id, name="Ejemplo", company_id=user.company_id))
            db.add(Invoice(id=invoice_id, number="001", type=kind, company_id=user.company_id,
                           total=100, issue_date=datetime.now(timezone.utc), **{key: partner_id}))

        posted = await asyncio.gather(*(submit(post_invoice, invoice_id=invoice_id) for _ in range(2)))
        assert sum(row is not None for row in posted) == 1
        payments = await asyncio.gather(pay_invoice(60), pay_invoice(60))
        accepted = [row for row in payments if row is not None]
        assert len(accepted) == 1
        assert [p.amount for p in accepted[0].payments] == [60]
        assert accepted[0].status == InvoiceStatus.PARTIALLY_PAID
        mixed = await asyncio.gather(
            pay_invoice(30),
            submit(direct, payment_in=PaymentRequest(amount=30, description="Abono"), **{key: partner_id}),
        )
        assert sum(row is not None for row in mixed) == 1
        assert await pay_invoice(20) is None
        async with sessions() as db:
            assert (await db.get(model, partner_id)).current_balance == 10
            invoice = await db.get(Invoice, invoice_id)
            assert invoice.amount_paid == (90 if mixed[0] else 60)
            payments = (await db.scalars(select(InvoicePayment))).all()
            assert sum(p.amount for p in payments) == invoice.amount_paid
            ledger = (await db.scalars(select(AccountLedger))).all()
            assert sorted(e.balance_after for e in ledger) == [10, 40, 100]
            assert sum(e.amount for e in ledger if e.type == LedgerType.PAYMENT) == 90
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
