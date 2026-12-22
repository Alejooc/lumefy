"""Dashboard KPI comparisons against disposable PostgreSQL."""
import asyncio
import os
import uuid
from datetime import date, datetime
from types import SimpleNamespace

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.dashboard import get_dashboard_stats
from app.models.company import Company
from app.models.sale import Sale, SaleStatus


def test_dashboard_comparison_counts_current_and_previous_company_days():
    asyncio.run(_run_dashboard_comparison())


async def _run_dashboard_comparison():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"dashboard_compare_{uuid.uuid4().hex}"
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
            db.add(Company(id=company_id, name="Comparativa QA", timezone="America/Bogota"))
            for created_at, total in (
                (datetime(2026, 12, 21, 6), 20),
                (datetime(2026, 12, 21, 7), 30),
                (datetime(2026, 12, 22, 6), 100),
            ):
                db.add(Sale(
                    company_id=company_id, branch_id=uuid.uuid4(), user_id=uuid.uuid4(),
                    status=SaleStatus.COMPLETED, subtotal=total, tax=0, discount=0,
                    shipping_cost=0, total=total, created_at=created_at,
                ))

        async with sessions() as db:
            result = await get_dashboard_stats(
                db=db,
                current_user=SimpleNamespace(
                    company_id=company_id,
                    role=SimpleNamespace(permissions={"view_dashboard": True, "view_reports": True}),
                    is_superuser=False,
                ),
                date_from=date(2026, 12, 22), date_to=date(2026, 12, 22),
            )

        cards = {card["title"]: card for card in result["cards"]}
        assert cards["Pedidos"]["amount"] == "1"
        assert cards["Pedidos"]["percentage"] == "-50%"
        assert cards["Ingresos"]["amount"] == "$100.00"
        assert cards["Ingresos"]["percentage"] == "+100%"
    finally:
        await engine.dispose()
        admin = create_async_engine(url)
        async with admin.begin() as connection:
            await connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await admin.dispose()
