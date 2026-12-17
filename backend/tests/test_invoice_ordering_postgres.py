"""Controlled transaction ordering for invoice and account payments."""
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
from app.api.v1.endpoints.suppliers import register_supplier_payment
from app.api.v1.endpoints.invoices import (
    cancel_draft_invoice, post_invoice, register_invoice_payment,
)
from app.models.account_ledger import AccountLedger
from app.models.audit import AuditLog
from app.models.client import Client
from app.models.invoice import Invoice, InvoiceItem, InvoicePayment, InvoiceStatus, InvoiceType
from app.models.payment_request import PaymentRequestRecord
from app.models.supplier import Supplier
from app.schemas.account_ledger import PaymentRequest
from app.schemas.invoice import InvoicePaymentCreate


@pytest.mark.parametrize("kind", list(InvoiceType))
@pytest.mark.parametrize("first", ["direct", "invoice", "two_payments", "cancel", "post",
                                   "cancel_direct", "direct_cancel", "replay_invoice", "replay_direct"])
def test_ordered_operations(kind, first):
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise(url, kind, first))


async def _exercise(url, kind, first):
    schema = f"ordering_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    user = SimpleNamespace(id=uuid4(), company_id=uuid4(), is_superuser=False,
                           role=SimpleNamespace(permissions={"all": True}))
    partner_id, invoice_id = uuid4(), uuid4()
    model, direct, key = ((Client, register_client_payment, "client_id") if kind == InvoiceType.SALE
                          else (Supplier, register_supplier_payment, "supplier_id"))
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for field in (AccountLedger.partner_type, AccountLedger.type, Invoice.type, Invoice.status):
                await conn.run_sync(field.type.create)
            for table in (Client, Supplier, AccountLedger, Invoice, InvoiceItem, InvoicePayment, AuditLog,
                          PaymentRequestRecord):
                await conn.execute(CreateTable(table.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add(model(id=partner_id, name="Ejemplo", company_id=user.company_id,
                         current_balance=0 if first in ("cancel", "post") else 100))
            db.add(Invoice(id=invoice_id, number="001", type=kind, company_id=user.company_id,
                           total=100, issue_date=datetime.now(timezone.utc), **{key: partner_id},
                           status=InvoiceStatus.DRAFT if first in ("cancel", "post", "cancel_direct", "direct_cancel") else InvoiceStatus.POSTED))

        ready, release, started = asyncio.Event(), asyncio.Event(), asyncio.Event()
        key_value = uuid4() if first.startswith("replay_") else None

        async def run(action, hold=False):
            async with sessions() as db:
                if hold:
                    commit = db.commit

                    async def gated_commit():
                        ready.set()
                        await release.wait()
                        await commit()

                    db.commit = gated_commit
                else:
                    started.set()
                try:
                    if action == "direct":
                        return await direct(db=db, current_user=user, **{key: partner_id},
                                            payment_in=PaymentRequest(amount=30, description="Abono"),
                                            idempotency_key=key_value)
                    if action == "invoice":
                        return await register_invoice_payment(
                            db=db, current_user=user, invoice_id=invoice_id,
                            payment_in=InvoicePaymentCreate(amount=30, method="CASH"),
                            idempotency_key=key_value)
                    operation = cancel_draft_invoice if action == "cancel" else post_invoice
                    return await operation(db=db, current_user=user, invoice_id=invoice_id)
                except HTTPException as exc:
                    assert exc.status_code == 400
                    return None

        a, b = {
            "direct": ("direct", "invoice"),
            "invoice": ("invoice", "direct"),
            "two_payments": ("invoice", "invoice"),
            "cancel": ("cancel", "post"),
            "post": ("post", "cancel"),
            "cancel_direct": ("cancel", "direct"),
            "direct_cancel": ("direct", "cancel"),
            "replay_invoice": ("invoice", "invoice"),
            "replay_direct": ("direct", "direct"),
        }[first]
        async with asyncio.timeout(20):
            task = asyncio.create_task(run(a, hold=True))
            await ready.wait()
            second = asyncio.create_task(run(b))
            await started.wait()
            release.set()
            results = await asyncio.gather(task, second)
        assert results[0] is not None
        assert (results[1] is None) == (first in ("cancel", "post"))
        async with sessions() as db:
            invoice = await db.get(Invoice, invoice_id)
            partner = await db.get(model, partner_id)
            payments = (await db.scalars(select(InvoicePayment))).all()
            if first in ("cancel", "post", "cancel_direct", "direct_cancel"):
                assert invoice.status == (InvoiceStatus.CANCELLED if first in ("cancel", "cancel_direct", "direct_cancel") else InvoiceStatus.POSTED)
                assert partner.current_balance == (70 if first in ("cancel_direct", "direct_cancel") else 0 if first == "cancel" else 100)
                if first in ("cancel_direct", "direct_cancel"):
                    assert invoice.amount_paid == 0
                    assert payments == []
                    ledger = (await db.scalars(select(AccountLedger))).all()
                    assert sum(entry.amount for entry in ledger) == 30
            else:
                assert partner.current_balance == (70 if key_value else 40)
                assert invoice.amount_paid == (0 if first == "replay_direct" else
                                               60 if first == "two_payments" else 30)
                assert sum(p.amount for p in payments) == invoice.amount_paid
                if key_value:
                    assert results[0].id == results[1].id
                    assert len((await db.scalars(select(PaymentRequestRecord))).all()) == 1
        if key_value:
            async with sessions() as db:
                with pytest.raises(HTTPException) as exc:
                    if first == "replay_invoice":
                        await register_invoice_payment(db=db, current_user=user, invoice_id=invoice_id,
                            payment_in=InvoicePaymentCreate(amount=31, method="CASH"), idempotency_key=key_value)
                    else:
                        await direct(db=db, current_user=user, **{key: partner_id},
                            payment_in=PaymentRequest(amount=31, description="Abono"), idempotency_key=key_value)
                assert exc.value.status_code == 409
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
