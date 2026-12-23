"""Report company-local day boundaries against a disposable PostgreSQL schema."""
import asyncio
import os
import uuid
from datetime import datetime
from types import SimpleNamespace

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.reports import get_sales_summary
from app.models.company import Company
from app.models.sale import Sale, SaleStatus


def test_sales_summary_uses_company_local_days_and_custom_period():
    asyncio.run(_run_sales_summary())


async def _run_sales_summary():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"report_tz_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    async with admin.begin() as connection:
        await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()

    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company_id = uuid.uuid4()
    try:
        async with engine.begin() as connection:
            await connection.run_sync(lambda sync: Sale.__table__.c.status.type.create(sync, checkfirst=True))
            for table in (Company.__table__, Sale.__table__):
                await connection.run_sync(lambda sync, table=table: sync.execute(
                    CreateTable(table, include_foreign_key_constraints=set())
                ))

        async with sessions.begin() as db:
            db.add(Company(id=company_id, name="Reporte QA", timezone="America/Bogota"))
            for created_at, total in (
                (datetime(2026, 12, 1, 4, 30), 10),  # Nov 30 local: outside range
                (datetime(2026, 12, 1, 5, 30), 20),  # Dec 1 local: included
                (datetime(2026, 12, 2, 4, 30), 30),  # Dec 1 local: included
                (datetime(2026, 12, 2, 5, 30), 40),  # Dec 2 local: outside range
            ):
                db.add(Sale(
                    company_id=company_id, branch_id=uuid.uuid4(), user_id=uuid.uuid4(),
                    status=SaleStatus.COMPLETED, subtotal=total, tax=0, discount=0,
                    shipping_cost=0, total=total, created_at=created_at,
                ))

        async with sessions() as db:
            report = await get_sales_summary(
                db=db, current_user=SimpleNamespace(company_id=company_id), days=30,
                start_date=datetime(2026, 12, 1), end_date=datetime(2026, 12, 1, 23, 59, 59, 999999),
            )
            assert len(report) == 1
            assert report[0].date == "2026-12-01"
            assert report[0].total == 50
            assert report[0].count == 2
    finally:
        await engine.dispose()
        admin = create_async_engine(url)
        async with admin.begin() as connection:
            await connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await admin.dispose()
