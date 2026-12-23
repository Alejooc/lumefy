"""Opt-in PostgreSQL integration tests for return approval effects.

Set ``LUMEFY_TEST_DATABASE_URL`` to a disposable PostgreSQL database. The test
creates an isolated schema and invokes the real approval endpoint concurrently
against synthetic tenant, sale, inventory, and client rows.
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
from app.models import (  # noqa: F401 - load every model into Base.metadata
    AccountLedger,
    Branch,
    Brand,
    Client,
    Company,
    Inventory,
    InventoryMovement,
    Product,
    ProductImage,
    ProductVariant,
    ReturnOrder,
    ReturnOrderItem,
    Sale,
    SaleItem,
    StorefrontOrder,
    UnitOfMeasure,
    User,
    Warehouse,
)
from app.models.inventory_movement import MovementType
from app.models.return_order import ReturnStatus, ReturnType
from app.models.sale import SaleStatus
from app.api.v1.endpoints.returns import approve_return, create_return
from app.schemas.return_order import ReturnOrderCreate, ReturnItemCreate


def test_postgres_concurrent_return_approval_applies_stock_and_credit_once():
    asyncio.run(_test_postgres_concurrent_return_approval_applies_stock_and_credit_once())


async def _test_postgres_concurrent_return_approval_applies_stock_and_credit_once():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"return_approval_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()

    engine = create_async_engine(
        url, connect_args={"server_settings": {"search_path": schema}}, pool_size=5
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as conn:
            required = {
                "companies", "branches", "warehouses", "users", "clients", "products",
                "product_variants", "product_images", "brands", "units_of_measure",
                "sales", "sale_items", "return_orders", "return_order_items", "inventory",
                "inventory_movements", "account_ledger", "storefront_orders",
            }
            # Retain the endpoint's eager-load/query tables plus every FK target.
            pending = list(required)
            while pending:
                table = Base.metadata.tables[pending.pop()]
                for foreign_key in table.foreign_keys:
                    target = foreign_key.column.table.name
                    if target not in required:
                        required.add(target)
                        pending.append(target)
            tables = [Base.metadata.tables[name] for name in required]
            await conn.run_sync(lambda sync_conn: Base.metadata.create_all(sync_conn, tables=tables))

        company_id, branch_id, warehouse_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        user_id, client_id, product_id, variant_id = (uuid.uuid4() for _ in range(4))
        sale_id, sale_item_id, return_id, inventory_id = (uuid.uuid4() for _ in range(4))
        async with sessions() as db:
            db.add(Company(id=company_id, name="Return integration tenant", currency="COP"))
            await db.commit()
            db.add_all([
                Branch(id=branch_id, company_id=company_id, name="Return branch"),
                User(
                    id=user_id, company_id=company_id,
                    email=f"{user_id}@example.invalid", hashed_password="synthetic",
                    full_name="Return Approver",
                ),
                Client(
                    id=client_id, company_id=company_id, name="Synthetic client",
                    current_balance=100,
                ),
                Product(
                    id=product_id, company_id=company_id, name="Returned item",
                    attributes={}, price=40, cost=10, track_inventory=True, sale_ok=True,
                ),
                ProductVariant(
                    id=variant_id, product_id=product_id, name="Blue / M", sku="RET-BL-M",
                    attributes={"Color": "Blue", "Size": "M"},
                ),
            ])
            await db.commit()
            db.add(Warehouse(
                id=warehouse_id, company_id=company_id, branch_id=branch_id,
                name="Returns warehouse", code="RET-TEST", is_default=True,
            ))
            await db.commit()
            db.add_all([
                Sale(
                    id=sale_id, company_id=company_id, branch_id=branch_id,
                    warehouse_id=warehouse_id, user_id=user_id, client_id=client_id,
                    status=SaleStatus.COMPLETED, subtotal=40, total=40,
                    payment_method="CREDIT",
                ),
                Inventory(
                    id=inventory_id, company_id=company_id, product_id=product_id,
                    variant_id=variant_id,
                    branch_id=branch_id, warehouse_id=warehouse_id, quantity=2,
                    reserved_quantity=0, average_cost=10,
                ),
            ])
            await db.commit()
            db.add(SaleItem(
                id=sale_item_id, company_id=company_id, sale_id=sale_id,
                product_id=product_id, variant_id=variant_id,
                quantity=2, price=20, discount=0, total=40,
            ))
            db.add(ReturnOrder(
                id=return_id, company_id=company_id, sale_id=sale_id,
                created_by=user_id, return_type=ReturnType.PARTIAL,
                status=ReturnStatus.PENDING, reason="Synthetic integration return",
                total_refund=20,
            ))
            await db.commit()
            db.add(ReturnOrderItem(
                company_id=company_id, return_order_id=return_id,
                sale_item_id=sale_item_id, product_id=product_id,
                quantity_returned=1, unit_price=20, subtotal=20,
            ))
            await db.commit()

        actor = SimpleNamespace(id=user_id, company_id=company_id)
        gate = asyncio.Barrier(2)

        async def approval_attempt():
            async with sessions() as db:
                await gate.wait()
                try:
                    return await approve_return(return_id, db=db, current_user=actor)
                except HTTPException as exc:
                    return exc

        outcomes = await asyncio.wait_for(
            asyncio.gather(approval_attempt(), approval_attempt()), timeout=30
        )
        succeeded = [item for item in outcomes if not isinstance(item, HTTPException)]
        rejected = [item for item in outcomes if isinstance(item, HTTPException)]
        assert len(succeeded) == 1
        assert len(rejected) == 1 and rejected[0].status_code == 400

        async with sessions() as db:
            ret = await db.get(ReturnOrder, return_id)
            stock = await db.get(Inventory, inventory_id)
            client = await db.get(Client, client_id)
            assert ret.status == ReturnStatus.APPROVED
            assert ret.return_type == ReturnType.PARTIAL
            assert ret.total_refund == 20
            assert ret.refund_status == "NOT_REQUIRED"  # credit balance is reversed in ledger
            assert stock.quantity == 3
            assert stock.variant_id == variant_id
            assert client.current_balance == 80
            assert await db.scalar(
                select(func.count()).select_from(InventoryMovement).where(
                    InventoryMovement.reference_id == str(return_id),
                    InventoryMovement.type == MovementType.IN,
                )
            ) == 1
            assert await db.scalar(
                select(func.count()).select_from(AccountLedger).where(
                    AccountLedger.reference_id == str(return_id),
                )
            ) == 1
            assert await db.scalar(
                select(func.sum(AccountLedger.amount)).where(
                    AccountLedger.reference_id == str(return_id),
                )
            ) == 20
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        async with cleanup.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await cleanup.dispose()


def test_postgres_concurrent_partial_returns_cannot_exceed_sold_quantity():
    asyncio.run(_test_postgres_concurrent_partial_returns_cannot_exceed_sold_quantity())


async def _test_postgres_concurrent_partial_returns_cannot_exceed_sold_quantity():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"return_create_race_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()

    engine = create_async_engine(
        url, connect_args={"server_settings": {"search_path": schema}}, pool_size=5
    )
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as conn:
            required = {
                "companies", "branches", "warehouses", "users", "clients", "products",
                "product_variants", "product_images", "brands", "units_of_measure",
                "sales", "sale_items", "return_orders", "return_order_items",
            }
            pending = list(required)
            while pending:
                table = Base.metadata.tables[pending.pop()]
                for foreign_key in table.foreign_keys:
                    target = foreign_key.column.table.name
                    if target not in required:
                        required.add(target)
                        pending.append(target)
            tables = [Base.metadata.tables[name] for name in required]
            await conn.run_sync(lambda sync_conn: Base.metadata.create_all(sync_conn, tables=tables))

        company_id, branch_id, user_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        product_id, sale_id, sale_item_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        async with sessions() as db:
            db.add(Company(id=company_id, name="Return create race tenant", currency="COP"))
            await db.commit()
            db.add_all([
                Branch(id=branch_id, company_id=company_id, name="Return race branch"),
                User(
                    id=user_id, company_id=company_id,
                    email=f"{user_id}@example.invalid", hashed_password="synthetic",
                    full_name="Return Requester",
                ),
                Product(
                    id=product_id, company_id=company_id, name="Last sellable unit",
                    attributes={}, price=55, cost=20, track_inventory=True, sale_ok=True,
                ),
            ])
            await db.commit()
            db.add(Sale(
                id=sale_id, company_id=company_id, branch_id=branch_id,
                user_id=user_id, status=SaleStatus.COMPLETED, subtotal=110, total=110,
                payment_method="CASH",
            ))
            await db.commit()
            db.add(SaleItem(
                id=sale_item_id, company_id=company_id, sale_id=sale_id,
                product_id=product_id, quantity=2, price=55, discount=0, total=110,
            ))
            await db.commit()

        actor = SimpleNamespace(id=user_id, company_id=company_id)
        request = ReturnOrderCreate(
            sale_id=sale_id,
            reason="Concurrent partial-return integration test",
            items=[ReturnItemCreate(sale_item_id=sale_item_id, quantity=1)],
        )
        gate = asyncio.Barrier(2)

        async def create_attempt():
            async with sessions() as db:
                await gate.wait()
                try:
                    return await create_return(db=db, return_in=request, current_user=actor)
                except HTTPException as exc:
                    return exc

        outcomes = await asyncio.wait_for(
            asyncio.gather(create_attempt(), create_attempt()), timeout=30
        )
        succeeded = [item for item in outcomes if not isinstance(item, HTTPException)]
        assert len(succeeded) == 2
        assert all(item.return_type == ReturnType.PARTIAL for item in succeeded)

        async with sessions() as db:
            with pytest.raises(HTTPException) as exc:
                await create_return(db=db, return_in=request, current_user=actor)
            assert exc.value.status_code == 400

        async with sessions() as db:
            returns = (await db.scalars(
                select(ReturnOrder).where(ReturnOrder.sale_id == sale_id)
            )).all()
            assert len(returns) == 2
            assert all(item.status == ReturnStatus.PENDING for item in returns)
            assert all(item.return_type == ReturnType.PARTIAL for item in returns)
            assert await db.scalar(
                select(func.coalesce(func.sum(ReturnOrderItem.quantity_returned), 0.0))
                .join(ReturnOrder, ReturnOrder.id == ReturnOrderItem.return_order_id)
                .where(ReturnOrderItem.sale_item_id == sale_item_id)
            ) == 2
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        async with cleanup.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await cleanup.dispose()
