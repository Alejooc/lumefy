import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from uuid import uuid4

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement
from app.services.integration_service import _sync_inventory
from app.services.integration_inventory_sync import InventorySyncServices, sync_inventory


def _services(*, items=None, branch=None, warehouse=None, embedded=None):
    writer = SimpleNamespace(upsert=AsyncMock(return_value=True))
    return InventorySyncServices(
        fetch_inventory=AsyncMock(return_value=items or []),
        endpoint_config=Mock(return_value={"path": "/inventory"}),
        load_embedded_inventory=AsyncMock(return_value=embedded or []),
        report_progress=AsyncMock(),
        resolve_location=AsyncMock(return_value=(branch, warehouse)),
        field_map=Mock(return_value={}),
        report_batch_progress=AsyncMock(),
        snapshot_writer=Mock(return_value=writer),
        record_error=Mock(),
        sync_embedded_rows=AsyncMock(return_value=len(embedded or [])),
        sync_inventory_row=AsyncMock(),
        normalize_row=Mock(),
        resolve_targets=AsyncMock(),
        linked_product=AsyncMock(),
        linked_variant=AsyncMock(),
    )


@pytest.mark.asyncio
async def test_empty_inventory_reports_terminal_progress_without_opening_location():
    services = _services()
    run = SimpleNamespace(details={"preserved": True}, items_failed=2, inventory_updated=4)

    await sync_inventory(Mock(), SimpleNamespace(), run, services=services)

    assert run.details == {"preserved": True, "inventory_message": "El origen no devolvió existencias."}
    services.report_progress.assert_awaited_once()
    assert services.report_progress.await_args.kwargs["percent"] == 100
    services.resolve_location.assert_not_awaited()


@pytest.mark.asyncio
async def test_missing_branch_records_provider_and_embedded_rows_without_committing():
    services = _services(items=[{"sku": "a"}, {"sku": "b"}], embedded=[{"sku": "c"}], branch=None)
    run = SimpleNamespace(details={}, items_failed=0, inventory_updated=0)
    db = SimpleNamespace()

    await sync_inventory(db, SimpleNamespace(), run, services=services, embedded_inventory=[{"sku": "c"}])

    assert run.items_failed == 3
    assert run.details["inventory_error"] == "La empresa no tiene una sucursal activa."
    services.record_error.assert_called_once_with(run, "branch_not_configured", records=3)
    assert not hasattr(db, "commit")
    services.snapshot_writer.assert_not_called()


def test_postgres_inventory_sync_preserves_reservations_and_outer_transaction():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise_postgres_inventory_sync(url))


async def _exercise_postgres_inventory_sync(url):
    schema = "integration_inventory_sync_" + uuid4().hex
    admin = create_async_engine(url)
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company_id, product_id, branch_id = uuid4(), uuid4(), uuid4()
    inventory_id = uuid4()
    try:
        async with engine.begin() as conn:
            await conn.execute(text("CREATE TYPE movementtype AS ENUM ('IN', 'OUT', 'ADJ', 'TRF', 'RESERVE', 'RELEASE')"))
            await conn.execute(text("""
                CREATE TABLE inventory (
                    id uuid PRIMARY KEY, created_at timestamp NOT NULL, updated_at timestamp NOT NULL,
                    is_active boolean NOT NULL, created_by_id uuid, updated_by_id uuid, company_id uuid,
                    user_id uuid, product_id uuid NOT NULL, variant_id uuid, branch_id uuid NOT NULL,
                    warehouse_id uuid, quantity double precision NOT NULL, reserved_quantity double precision NOT NULL,
                    average_cost double precision NOT NULL, location varchar, batch_number varchar, expiry_date date
                )
            """))
            await conn.execute(text("""
                CREATE TABLE inventory_movements (
                    id uuid PRIMARY KEY, created_at timestamp NOT NULL, updated_at timestamp NOT NULL,
                    is_active boolean NOT NULL, created_by_id uuid, updated_by_id uuid, company_id uuid,
                    user_id uuid, product_id uuid NOT NULL, variant_id uuid, branch_id uuid NOT NULL,
                    warehouse_id uuid, type movementtype NOT NULL, quantity double precision NOT NULL,
                    previous_stock double precision NOT NULL, new_stock double precision NOT NULL,
                    unit_cost double precision NOT NULL, reference_id varchar, reason varchar
                )
            """))
            await conn.execute(text("""
                INSERT INTO inventory (
                    id, created_at, updated_at, is_active, company_id, product_id, branch_id,
                    quantity, reserved_quantity, average_cost
                ) VALUES (:id, now(), now(), true, :company, :product, :branch, 5, 6, 0)
            """), {"id": inventory_id, "company": company_id, "product": product_id, "branch": branch_id})

        source = SimpleNamespace(company_id=company_id, configuration={})
        run = SimpleNamespace(
            id=uuid4(), inventory_processed=0, inventory_updated=0, items_failed=0, details={},
        )
        product = SimpleNamespace(id=product_id)
        branch = SimpleNamespace(id=branch_id)
        with (
            patch("app.services.integration_service._fetch_inventory", new=AsyncMock(return_value=[])),
            patch("app.services.integration_service._resolve_inventory_location",
                  new=AsyncMock(return_value=(branch, None))),
        ):
            async with sessions() as db:
                await _sync_inventory(
                    db, source, run,
                    embedded_inventory=[
                        {"product": product, "variant": None, "quantity": 4},
                        {"product": product, "variant": None, "quantity": 8},
                    ],
                )
                stock = await db.scalar(select(Inventory).where(Inventory.id == inventory_id))
                movements = (await db.execute(select(InventoryMovement))).scalars().all()
                assert stock.quantity == 8
                assert stock.reserved_quantity == 6
                assert run.inventory_processed == 2
                assert run.inventory_updated == 1
                assert run.items_failed == 1
                assert len(movements) == 1
                assert movements[0].quantity == 3
                assert movements[0].previous_stock == 5
                assert movements[0].new_stock == 8
                await db.rollback()
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Inventory)) == 1
            assert await db.scalar(select(func.count()).select_from(InventoryMovement)) == 0
    finally:
        await engine.dispose()
        async with admin.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await admin.dispose()
