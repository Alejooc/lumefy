"""PostgreSQL race test for a live POS checkout contending with drawer close.

This opt-in test uses ``LUMEFY_TEST_DATABASE_URL`` and creates a private schema.
It calls the real POS checkout and close endpoint functions with synthetic rows.
"""

import asyncio
import os
import uuid
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.database import Base
from app.models import (  # noqa: F401 - populate metadata before create_all
    Branch,
    Company,
    Inventory,
    InventoryMovement,
    POSCheckoutRequest,
    POSSession,
    POSSessionStatus,
    Product,
    Sale,
    Payment,
    User,
    Warehouse,
)
from app.api.v1.endpoints.pos import close_pos_session, pos_checkout
from app.schemas.pos import POSCartItem, POSCheckout, POSSessionCloseIn


def test_postgres_checkout_waiting_on_stock_cannot_post_after_drawer_closes():
    asyncio.run(_test_checkout_waiting_on_stock_cannot_post_after_drawer_closes())


def test_postgres_close_waits_for_checkout_and_reconciles_mixed_tenders():
    asyncio.run(_test_close_waits_for_checkout_and_includes_its_cash_sale())


async def _test_checkout_waiting_on_stock_cannot_post_after_drawer_closes():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"pos_close_race_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()

    engine = create_async_engine(
        url,
        connect_args={"server_settings": {
            "search_path": schema,
            "application_name": f"lumefy_{schema}",
        }},
        pool_size=8,
        max_overflow=0,
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as conn:
            required_tables = {
                "companies", "branches", "warehouses", "users", "products", "inventory",
                "pos_sessions", "sales", "sale_items", "payments", "inventory_movements",
                "pos_checkout_requests", "audit_logs", "outbox_events",
            }
            # Include foreign-key targets for these business tables, while
            # avoiding unrelated storefront metadata that the live checkout
            # path never touches.
            pending = list(required_tables)
            while pending:
                table = Base.metadata.tables[pending.pop()]
                for foreign_key in table.foreign_keys:
                    target = foreign_key.column.table.name
                    if target not in required_tables:
                        required_tables.add(target)
                        pending.append(target)
            tables = [Base.metadata.tables[name] for name in required_tables]
            await conn.run_sync(
                lambda sync_conn: Base.metadata.create_all(sync_conn, tables=tables)
            )

        company_id, branch_id, warehouse_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        user_id, product_id, inventory_id, pos_session_id = (
            uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        )
        async with sessions() as db:
            db.add(Company(id=company_id, name="Race test tenant", currency="COP"))
            await db.commit()
            db.add_all([
                Branch(id=branch_id, company_id=company_id, name="Race test branch", allow_pos=True),
                User(
                    id=user_id, company_id=company_id, email=f"{user_id}@example.invalid",
                    hashed_password="not-a-real-password", full_name="Race Test Cashier",
                ),
                Product(
                    id=product_id, company_id=company_id, name="Synthetic stock item",
                    attributes={}, price=25, cost=5, track_inventory=True, sale_ok=True,
                ),
            ])
            await db.commit()
            db.add(Warehouse(
                id=warehouse_id, company_id=company_id, branch_id=branch_id,
                name="POS stock", code="POS-RACE", is_default=True,
            ))
            await db.commit()
            db.add_all([
                Inventory(
                    id=inventory_id, company_id=company_id, product_id=product_id,
                    branch_id=branch_id, warehouse_id=warehouse_id,
                    quantity=2, reserved_quantity=0, average_cost=5,
                ),
                POSSession(
                    id=pos_session_id, company_id=company_id, branch_id=branch_id,
                    user_id=user_id, status=POSSessionStatus.OPEN, opening_amount=100,
                    counted_amount=0, expected_amount=100, over_short=0,
                ),
            ])
            await db.commit()

        current_user = SimpleNamespace(
            id=user_id, company_id=company_id, email=f"{user_id}@example.invalid",
            full_name="Race Test Cashier", is_superuser=False, role=None,
        )
        checkout = POSCheckout(
            idempotency_key=uuid.uuid4(),
            branch_id=branch_id,
            items=[POSCartItem(product_id=product_id, quantity=1, price=25, discount=0)],
            payment_method="CASH",
            amount_paid=25,
        )

        # Pause checkout at the same inventory row it will lock before looking
        # up the open session. Then close the drawer and let checkout continue.
        stock_lock = sessions()
        await stock_lock.begin()
        await stock_lock.scalar(
            select(Inventory).where(Inventory.id == inventory_id).with_for_update()
        )
        async def run_checkout():
            async with sessions() as db:
                return await pos_checkout(db=db, checkout_in=checkout, current_user=current_user)

        checkout_task = asyncio.create_task(run_checkout())
        try:
            waiter_seen = False
            for _ in range(200):
                async with sessions() as observer:
                    waiter_seen = bool(await observer.scalar(text(
                        "SELECT EXISTS (SELECT 1 FROM pg_stat_activity "
                        "WHERE application_name = :app AND wait_event_type = 'Lock')"
                    ), {"app": f"lumefy_{schema}"}))
                if waiter_seen:
                    break
                if checkout_task.done():
                    await checkout_task
                await asyncio.sleep(0.025)
            assert waiter_seen, "checkout never reached the locked inventory row"

            async with sessions() as db:
                closed = await close_pos_session(
                    session_id=pos_session_id,
                    payload=POSSessionCloseIn(counted_amount=100),
                    db=db,
                    current_user=current_user,
                )
            assert closed.status.value == "CLOSED"
        finally:
            await stock_lock.rollback()
            await stock_lock.close()

        with pytest.raises(HTTPException) as error:
            await asyncio.wait_for(checkout_task, timeout=10)
        assert error.value.status_code == 400
        assert "abrir caja" in str(error.value.detail).lower()

        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Sale)) == 0
            assert await db.scalar(select(func.count()).select_from(Payment)) == 0
            assert await db.scalar(select(func.count()).select_from(InventoryMovement)) == 0
            assert await db.scalar(select(func.count()).select_from(POSCheckoutRequest)) == 0
            inventory = await db.get(Inventory, inventory_id)
            assert inventory.quantity == 2
            pos_session = await db.get(POSSession, pos_session_id)
            assert pos_session.status == POSSessionStatus.CLOSED
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        async with cleanup.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await cleanup.dispose()


async def _test_close_waits_for_checkout_and_includes_its_cash_sale():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"pos_close_wins_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()

    app_name = f"lumefy_{schema}"
    engine = create_async_engine(
        url,
        connect_args={"server_settings": {"search_path": schema, "application_name": app_name}},
        pool_size=8,
        max_overflow=0,
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as conn:
            required_tables = {
                "companies", "branches", "warehouses", "users", "products", "inventory",
                "pos_sessions", "sales", "sale_items", "payments", "inventory_movements",
                "pos_checkout_requests", "audit_logs", "outbox_events",
            }
            pending = list(required_tables)
            while pending:
                table = Base.metadata.tables[pending.pop()]
                for foreign_key in table.foreign_keys:
                    target = foreign_key.column.table.name
                    if target not in required_tables:
                        required_tables.add(target)
                        pending.append(target)
            tables = [Base.metadata.tables[name] for name in required_tables]
            await conn.run_sync(
                lambda sync_conn: Base.metadata.create_all(sync_conn, tables=tables)
            )
            # Hold the checkout after its SELECT ... FOR UPDATE on POSSession,
            # giving the concurrent close a deterministic opportunity to wait.
            await conn.execute(text("""
                CREATE FUNCTION pause_pos_sale_insert() RETURNS trigger
                LANGUAGE plpgsql AS $$
                BEGIN
                    PERFORM pg_sleep(0.6);
                    RETURN NEW;
                END;
                $$
            """))
            await conn.execute(text("""
                CREATE TRIGGER pause_pos_sale_insert_trigger
                BEFORE INSERT ON sales
                FOR EACH ROW EXECUTE FUNCTION pause_pos_sale_insert()
            """))

        company_id, branch_id, warehouse_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        user_id, product_id, inventory_id, pos_session_id = (
            uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        )
        async with sessions() as db:
            db.add(Company(id=company_id, name="Race test tenant", currency="COP"))
            await db.commit()
            db.add_all([
                Branch(id=branch_id, company_id=company_id, name="Race test branch", allow_pos=True),
                User(
                    id=user_id, company_id=company_id, email=f"{user_id}@example.invalid",
                    hashed_password="not-a-real-password", full_name="Race Test Cashier",
                ),
                Product(
                    id=product_id, company_id=company_id, name="Synthetic stock item",
                    attributes={}, price=25, cost=5, track_inventory=True, sale_ok=True,
                ),
            ])
            await db.commit()
            db.add(Warehouse(
                id=warehouse_id, company_id=company_id, branch_id=branch_id,
                name="POS stock", code="POS-RACE", is_default=True,
            ))
            await db.commit()
            db.add_all([
                Inventory(
                    id=inventory_id, company_id=company_id, product_id=product_id,
                    branch_id=branch_id, warehouse_id=warehouse_id,
                    quantity=2, reserved_quantity=0, average_cost=5,
                ),
                POSSession(
                    id=pos_session_id, company_id=company_id, branch_id=branch_id,
                    user_id=user_id, status=POSSessionStatus.OPEN, opening_amount=100,
                    counted_amount=0, expected_amount=100, over_short=0,
                ),
            ])
            await db.commit()

        current_user = SimpleNamespace(
            id=user_id, company_id=company_id, email=f"{user_id}@example.invalid",
            full_name="Race Test Cashier", is_superuser=False, role=None,
        )
        checkout = POSCheckout(
            idempotency_key=uuid.uuid4(), branch_id=branch_id,
            items=[POSCartItem(product_id=product_id, quantity=1, price=25, discount=0)],
            payment_method="MIXED", amount_paid=25,
            payment_splits=[
                {"method": "CASH", "amount": 10},
                {"method": "CARD", "amount": 15},
            ],
            cash_received=20,
        )

        async def run_checkout():
            async with sessions() as db:
                return await pos_checkout(db=db, checkout_in=checkout, current_user=current_user)

        async def run_close():
            async with sessions() as db:
                return await close_pos_session(
                    session_id=pos_session_id,
                    payload=POSSessionCloseIn(counted_amount=110),
                    db=db,
                    current_user=current_user,
                )

        checkout_task = asyncio.create_task(run_checkout())
        try:
            insert_paused = False
            for _ in range(200):
                async with sessions() as observer:
                    insert_paused = bool(await observer.scalar(text(
                        "SELECT EXISTS (SELECT 1 FROM pg_stat_activity "
                        "WHERE application_name = :app AND wait_event = 'PgSleep' "
                        "AND query ILIKE 'INSERT INTO sales%')"
                    ), {"app": app_name}))
                if insert_paused:
                    break
                if checkout_task.done():
                    await checkout_task
                await asyncio.sleep(0.015)
            assert insert_paused, "checkout did not reach post-session-lock sale insert"

            close_task = asyncio.create_task(run_close())
            close_waiting = False
            for _ in range(200):
                async with sessions() as observer:
                    close_waiting = bool(await observer.scalar(text(
                        "SELECT EXISTS (SELECT 1 FROM pg_stat_activity "
                        "WHERE application_name = :app AND wait_event_type = 'Lock' "
                        "AND query ILIKE 'SELECT pos_sessions.%FOR UPDATE%')"
                    ), {"app": app_name}))
                if close_waiting:
                    break
                if close_task.done():
                    await close_task
                await asyncio.sleep(0.015)
            assert close_waiting, "drawer close did not wait for the checkout's session lock"

            sale_response = await asyncio.wait_for(checkout_task, timeout=10)
            closed = await asyncio.wait_for(close_task, timeout=10)
        finally:
            if not checkout_task.done():
                checkout_task.cancel()
            if "close_task" in locals() and not close_task.done():
                close_task.cancel()
            await asyncio.gather(
                checkout_task,
                *( [close_task] if "close_task" in locals() else [] ),
                return_exceptions=True,
            )

        assert sale_response["success"] is True
        assert closed.status.value == "CLOSED"
        assert closed.cash_sales_total == 10
        assert closed.expected_amount == 110

        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Sale)) == 1
            assert await db.scalar(select(func.count()).select_from(Payment)) == 2
            assert await db.scalar(select(func.count()).select_from(InventoryMovement)) == 1
            assert await db.scalar(select(func.count()).select_from(POSCheckoutRequest)) == 1
            inventory = await db.get(Inventory, inventory_id)
            assert inventory.quantity == 1
            sale = await db.get(Sale, uuid.UUID(sale_response["sale_id"]))
            assert sale.pos_session_id == pos_session_id
            assert sale.total == 25
            payments = (await db.execute(select(Payment).where(Payment.sale_id == sale.id))).scalars().all()
            assert {(payment.method, payment.amount) for payment in payments} == {
                ("CASH", 10), ("CARD", 15),
            }
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        async with cleanup.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await cleanup.dispose()
