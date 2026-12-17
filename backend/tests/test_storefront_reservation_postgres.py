"""Opt-in concurrency test for ecommerce stock reservation on PostgreSQL."""

import asyncio
import os
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1.endpoints.storefront import _reserve_storefront_sale
from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.sale import SaleStatus
from app.services.inventory_stock import lock_sale_inventory


def test_postgres_last_unit_can_be_reserved_by_only_one_storefront_sale():
    """Two distinct ecommerce confirmations cannot reserve the same last unit.

    Set LUMEFY_TEST_DATABASE_URL to a disposable PostgreSQL database. The test
    creates and drops a private schema, never touching application tables.
    """
    asyncio.run(_run_postgres_last_unit_reservation_race())


def test_postgres_pos_and_storefront_cannot_commit_the_same_last_unit():
    asyncio.run(_run_postgres_pos_storefront_last_unit_race())


async def _run_postgres_pos_storefront_last_unit_race():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    schema = f"channel_stock_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company_id, user_id = uuid.uuid4(), uuid.uuid4()
    product_id, branch_id, warehouse_id, inventory_id = (uuid.uuid4() for _ in range(4))
    async with engine.begin() as conn:
        await conn.execute(text("CREATE TYPE movementtype AS ENUM ('IN', 'OUT', 'ADJ', 'TRF', 'RESERVE', 'RELEASE')"))
        await conn.execute(text("""
            CREATE TABLE inventory (
                id uuid PRIMARY KEY, created_at timestamp NOT NULL, updated_at timestamp NOT NULL,
                is_active boolean NOT NULL, created_by_id uuid, updated_by_id uuid, company_id uuid,
                product_id uuid NOT NULL, variant_id uuid, branch_id uuid NOT NULL, warehouse_id uuid,
                quantity double precision NOT NULL, reserved_quantity double precision NOT NULL,
                average_cost double precision NOT NULL, location varchar, batch_number varchar, expiry_date date
            )
        """))
        await conn.execute(text("""
            CREATE TABLE inventory_movements (
                id uuid PRIMARY KEY, created_at timestamp NOT NULL, updated_at timestamp NOT NULL,
                is_active boolean NOT NULL, created_by_id uuid, updated_by_id uuid, company_id uuid,
                product_id uuid NOT NULL, variant_id uuid, branch_id uuid NOT NULL, warehouse_id uuid,
                user_id uuid, type movementtype NOT NULL, quantity double precision NOT NULL,
                previous_stock double precision NOT NULL, new_stock double precision NOT NULL,
                unit_cost double precision NOT NULL, reference_id varchar, reason varchar
            )
        """))
        await conn.execute(text("""
            INSERT INTO inventory
              (id,created_at,updated_at,is_active,company_id,product_id,branch_id,warehouse_id,quantity,reserved_quantity,average_cost)
            VALUES (:id,now(),now(),true,:company,:product,:branch,:warehouse,1,0,10)
        """), {"id": inventory_id, "company": company_id, "product": product_id, "branch": branch_id, "warehouse": warehouse_id})

    sale_item = SimpleNamespace(product_id=product_id, variant_id=None, quantity=1.0, product=SimpleNamespace(track_inventory=True))
    online_sale = SimpleNamespace(
        id=uuid.uuid4(), status=SaleStatus.DRAFT, items=[sale_item], warehouse_id=warehouse_id,
        branch_id=branch_id, user_id=user_id, company_id=company_id,
    )
    gate = asyncio.Barrier(2)

    async def storefront_attempt():
        async with sessions() as db:
            await gate.wait()
            with patch("app.api.v1.endpoints.storefront.log_sale_event", new=AsyncMock()), patch(
                "app.api.v1.endpoints.storefront.enqueue_outbox_event"
            ):
                reserved = await _reserve_storefront_sale(db, online_sale)
            await db.commit()
            return ("storefront", reserved)

    async def pos_stock_attempt():
        async with sessions() as db:
            await gate.wait()
            inventory = await lock_sale_inventory(
                db, company_id=company_id, branch_id=branch_id, warehouse_id=warehouse_id,
                product_id=product_id, variant_id=None,
            )
            available = inventory.quantity - inventory.reserved_quantity if inventory else 0
            if available < 1:
                await db.rollback()
                return ("pos", False)
            previous = inventory.quantity
            inventory.quantity -= 1
            db.add(InventoryMovement(
                product_id=product_id, branch_id=branch_id, warehouse_id=warehouse_id,
                user_id=user_id, type=MovementType.OUT, quantity=-1,
                previous_stock=previous, new_stock=inventory.quantity, unit_cost=inventory.average_cost,
                reference_id=str(uuid.uuid4()), reason="POS test", company_id=company_id,
            ))
            await db.commit()
            return ("pos", True)

    try:
        outcomes = await asyncio.wait_for(asyncio.gather(storefront_attempt(), pos_stock_attempt()), timeout=15)
        assert sum(success for _, success in outcomes) == 1
        async with sessions() as db:
            inventory = await db.get(Inventory, inventory_id)
            movements = (await db.scalars(select(InventoryMovement))).all()
            assert inventory is not None
            assert inventory.quantity - inventory.reserved_quantity == 0
            assert len(movements) == 1
            winner = next(channel for channel, success in outcomes if success)
            assert movements[0].type == (MovementType.RESERVE if winner == "storefront" else MovementType.OUT)
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        try:
            async with cleanup.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            await cleanup.dispose()


async def _run_postgres_last_unit_reservation_race():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"storefront_reserve_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    try:
        async with admin.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    finally:
        await admin.dispose()

    engine = create_async_engine(
        url,
        connect_args={"server_settings": {"search_path": schema}},
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    product_id, branch_id, warehouse_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    company_id, user_id = uuid.uuid4(), uuid.uuid4()
    inventory_id = uuid.uuid4()

    try:
        async with engine.begin() as conn:
            await conn.execute(text("CREATE TYPE movementtype AS ENUM ('IN', 'OUT', 'ADJ', 'TRF', 'RESERVE', 'RELEASE')"))
            await conn.execute(text("""
                CREATE TABLE inventory (
                    id uuid PRIMARY KEY,
                    created_at timestamp NOT NULL,
                    updated_at timestamp NOT NULL,
                    is_active boolean NOT NULL,
                    created_by_id uuid,
                    updated_by_id uuid,
                    company_id uuid,
                    product_id uuid NOT NULL,
                    variant_id uuid,
                    branch_id uuid NOT NULL,
                    warehouse_id uuid,
                    quantity double precision NOT NULL,
                    reserved_quantity double precision NOT NULL,
                    average_cost double precision NOT NULL,
                    location varchar,
                    batch_number varchar,
                    expiry_date date
                )
            """))
            await conn.execute(text("""
                CREATE TABLE inventory_movements (
                    id uuid PRIMARY KEY,
                    created_at timestamp NOT NULL,
                    updated_at timestamp NOT NULL,
                    is_active boolean NOT NULL,
                    created_by_id uuid,
                    updated_by_id uuid,
                    company_id uuid,
                    product_id uuid NOT NULL,
                    variant_id uuid,
                    branch_id uuid NOT NULL,
                    warehouse_id uuid,
                    user_id uuid,
                    type movementtype NOT NULL,
                    quantity double precision NOT NULL,
                    previous_stock double precision NOT NULL,
                    new_stock double precision NOT NULL,
                    unit_cost double precision NOT NULL,
                    reference_id varchar,
                    reason varchar
                )
            """))
            await conn.execute(text("""
                INSERT INTO inventory (
                    id, created_at, updated_at, is_active, company_id, product_id,
                    branch_id, warehouse_id, quantity, reserved_quantity, average_cost
                ) VALUES (
                    :id, now(), now(), true, :company_id, :product_id,
                    :branch_id, :warehouse_id, 1, 0, 12.5
                )
            """), {
                "id": inventory_id,
                "company_id": company_id,
                "product_id": product_id,
                "branch_id": branch_id,
                "warehouse_id": warehouse_id,
            })

        # Items and their tracked product are already loaded, so only the
        # actual shared inventory row participates in the tested transaction.
        def new_sale():
            item = SimpleNamespace(
                product_id=product_id,
                variant_id=None,
                quantity=1.0,
                product=SimpleNamespace(track_inventory=True),
            )
            return SimpleNamespace(
                id=uuid.uuid4(),
                status=SaleStatus.DRAFT,
                items=[item],
                warehouse_id=warehouse_id,
                branch_id=branch_id,
                user_id=user_id,
                company_id=company_id,
            )

        sales = [new_sale(), new_sale()]
        start_together = asyncio.Barrier(2)

        async def confirm(sale):
            async with sessions() as db:
                await start_together.wait()
                result = await _reserve_storefront_sale(db, sale)
                await db.commit()
                return result

        # Timeline/audit and outbox writes are nonessential side effects for
        # this focused database test; the reservation helper and stock writes
        # remain the real implementation in real PostgreSQL transactions.
        with (
            patch("app.api.v1.endpoints.storefront.log_sale_event", new=AsyncMock()),
            patch("app.api.v1.endpoints.storefront.enqueue_outbox_event"),
        ):
            outcomes = await asyncio.wait_for(
                asyncio.gather(*(confirm(sale) for sale in sales)), timeout=15
            )

        assert sorted(outcomes) == [False, True]
        winning_sale = sales[outcomes.index(True)]
        losing_sale = sales[outcomes.index(False)]
        assert winning_sale.status == SaleStatus.CONFIRMED
        assert losing_sale.status == SaleStatus.DRAFT

        async with sessions() as db:
            stock = await db.get(Inventory, inventory_id)
            movement_count = await db.scalar(text("SELECT count(*) FROM inventory_movements"))
            assert stock is not None
            assert stock.quantity == 1
            assert stock.reserved_quantity == 1
            assert movement_count == 1
            reference = await db.scalar(
                text("SELECT reference_id FROM inventory_movements")
            )
            assert reference == str(winning_sale.id)
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        try:
            async with cleanup.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            await cleanup.dispose()
