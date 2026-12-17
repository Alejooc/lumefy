"""Exercise supplier lookup and concurrent payments in an isolated schema."""
import asyncio
import os
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.suppliers import get_supplier_statement, read_supplier, register_supplier_payment
from app.models.account_ledger import AccountLedger, LedgerType, PartnerType
from app.models.supplier import Supplier
from app.schemas.account_ledger import PaymentRequest


def test_supplier_detail_and_concurrent_payments_are_scoped_to_company():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise_supplier(url))


async def _exercise_supplier(url):
    schema = f"supplier_test_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    owner = SimpleNamespace(company_id=uuid4(), id=uuid4())
    other = SimpleNamespace(company_id=uuid4(), id=uuid4())
    supplier_id = uuid4()
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            for field in (AccountLedger.partner_type, AccountLedger.type):
                await conn.run_sync(field.type.create)
            for model in (Supplier, AccountLedger):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add(Supplier(id=supplier_id, name="Tela", company_id=owner.company_id, current_balance=100))
            db.add(AccountLedger(partner_id=supplier_id, company_id=other.company_id,
                                 partner_type=PartnerType.SUPPLIER, type=LedgerType.CHARGE,
                                 amount=1, balance_after=1, description="Otra empresa"))
        async with sessions() as db:
            assert (await read_supplier(supplier_id, db, owner)).name == "Tela"
            with pytest.raises(HTTPException) as denied:
                await read_supplier(supplier_id, db, other)
            assert denied.value.status_code == 404

        async def pay():
            async with sessions() as db:
                try:
                    await register_supplier_payment(
                        db=db, current_user=owner, supplier_id=supplier_id,
                        payment_in=PaymentRequest(amount=70, description="Abono"),
                    )
                    return 200
                except HTTPException as error:
                    return error.status_code

        assert sorted(await asyncio.gather(pay(), pay())) == [200, 400]
        async with sessions() as db:
            statement = await get_supplier_statement(db=db, supplier_id=supplier_id, current_user=owner)
            assert statement["current_balance"] == 30
            assert [entry.amount for entry in statement["entries"]] == [70]
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
