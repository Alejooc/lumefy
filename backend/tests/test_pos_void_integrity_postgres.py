"""PostgreSQL checks for POS void warehouse identity and concurrency."""

import asyncio
import os
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.database import Base
from app.models import (
    Branch,
    Company,
    Inventory,
    InventoryMovement,
    POSSession,
    POSSessionStatus,
    Product,
    Sale,
    SaleItem,
    SaleStatus,
    User,
    Warehouse,
)
from app.models.inventory_movement import MovementType
from app.api.v1.endpoints.pos import void_pos_sale
from app.schemas.pos import POSVoidIn


def test_postgres_pos_void_restores_sale_warehouse_once_and_rejects_unsafe_voids():
    asyncio.run(_run_pos_void_integrity())


async def _run_pos_void_integrity():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"pos_void_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    async with admin.begin() as conn:
        await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
    await admin.dispose()

    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company_id, branch_id, user_id, product_id = (uuid.uuid4() for _ in range(4))
    active_session_id, closed_session_id = uuid.uuid4(), uuid.uuid4()
    sale_id, card_sale_id, closed_sale_id = (uuid.uuid4() for _ in range(3))
    sale_warehouse_id, other_warehouse_id = uuid.uuid4(), uuid.uuid4()
    sale_stock_id, other_stock_id = uuid.uuid4(), uuid.uuid4()
    try:
        async with engine.begin() as conn:
            required = {
                "companies", "branches", "warehouses", "users", "products", "inventory",
                "inventory_movements", "pos_sessions", "sales", "sale_items", "payments",
            }
            pending = list(required)
            while pending:
                table = Base.metadata.tables[pending.pop()]
                for foreign_key in table.foreign_keys:
                    target = foreign_key.column.table.name
                    if target not in required:
                        required.add(target)
                        pending.append(target)
            await conn.run_sync(lambda sync_conn: Base.metadata.create_all(
                sync_conn, tables=[Base.metadata.tables[name] for name in required]
            ))

        async with sessions() as db:
            db.add(Company(id=company_id, name="POS void tenant", currency="COP"))
            await db.commit()
            db.add_all([
                Branch(id=branch_id, company_id=company_id, name="Sucursal POS", allow_pos=True),
                User(
                    id=user_id, company_id=company_id, email=f"{user_id}@example.invalid",
                    hashed_password="synthetic-only", full_name="POS Manager",
                ),
                Product(
                    id=product_id, company_id=company_id, name="Producto de prueba", attributes={},
                    price=25, cost=5, track_inventory=True, sale_ok=True,
                ),
                POSSession(
                    id=active_session_id, company_id=company_id, branch_id=branch_id,
                    user_id=user_id, status=POSSessionStatus.OPEN, opening_amount=100,
                    expected_amount=100, counted_amount=0, over_short=0,
                ),
                POSSession(
                    id=closed_session_id, company_id=company_id, branch_id=branch_id,
                    user_id=user_id, status=POSSessionStatus.CLOSED, opening_amount=100,
                    expected_amount=100, counted_amount=100, over_short=0,
                ),
            ])
            await db.commit()
            db.add_all([
                Warehouse(
                    id=sale_warehouse_id, company_id=company_id, branch_id=branch_id,
                    name="Bodega de venta", code="SALE", is_default=True,
                ),
                Warehouse(
                    id=other_warehouse_id, company_id=company_id, branch_id=branch_id,
                    name="Otra bodega", code="OTHER", is_default=False,
                ),
            ])
            await db.commit()
            db.add_all([
                Inventory(
                    id=sale_stock_id, company_id=company_id, product_id=product_id,
                    branch_id=branch_id, warehouse_id=sale_warehouse_id,
                    quantity=0, reserved_quantity=0, average_cost=5,
                ),
                Inventory(
                    id=other_stock_id, company_id=company_id, product_id=product_id,
                    branch_id=branch_id, warehouse_id=other_warehouse_id,
                    quantity=20, reserved_quantity=0, average_cost=5,
                ),
                Sale(
                    id=sale_id, company_id=company_id, branch_id=branch_id,
                    warehouse_id=sale_warehouse_id, user_id=user_id, pos_session_id=active_session_id,
                    status=SaleStatus.COMPLETED, payment_method="CASH", subtotal=50, total=50,
                ),
                Sale(
                    id=card_sale_id, company_id=company_id, branch_id=branch_id,
                    warehouse_id=sale_warehouse_id, user_id=user_id, pos_session_id=active_session_id,
                    status=SaleStatus.COMPLETED, payment_method="CARD", subtotal=25, total=25,
                ),
                Sale(
                    id=closed_sale_id, company_id=company_id, branch_id=branch_id,
                    warehouse_id=sale_warehouse_id, user_id=user_id, pos_session_id=closed_session_id,
                    status=SaleStatus.COMPLETED, payment_method="CASH", subtotal=25, total=25,
                ),
                SaleItem(sale_id=sale_id, product_id=product_id, quantity=2, price=25, discount=0, total=50),
                SaleItem(sale_id=card_sale_id, product_id=product_id, quantity=1, price=25, discount=0, total=25),
                SaleItem(sale_id=closed_sale_id, product_id=product_id, quantity=1, price=25, discount=0, total=25),
            ])
            await db.commit()

        current_user = SimpleNamespace(
            id=user_id, company_id=company_id, email=f"{user_id}@example.invalid",
            full_name="POS Manager", is_superuser=True, role=None,
        )

        async def void_cash_sale():
            async with sessions() as db:
                try:
                    result = await void_pos_sale(
                        sale_id=sale_id, payload=POSVoidIn(reason="Error de caja"), db=db,
                        current_user=current_user,
                    )
                    return ("ok", result.status)
                except HTTPException as exc:
                    await db.rollback()
                    return ("http", exc.status_code)

        with patch("app.api.v1.endpoints.pos._load_pos_settings", new=AsyncMock(return_value={"require_manager_for_void": False})):
            outcomes = await asyncio.wait_for(asyncio.gather(void_cash_sale(), void_cash_sale()), timeout=15)
            assert sorted(outcomes, key=str) == sorted([("ok", "CANCELLED"), ("http", 400)], key=str)

            async with sessions() as db:
                for invalid_sale_id, expected_status in ((card_sale_id, 409), (closed_sale_id, 409)):
                    with pytest.raises(HTTPException) as error:
                        await void_pos_sale(
                            sale_id=invalid_sale_id, payload=POSVoidIn(reason="Prueba"), db=db,
                            current_user=current_user,
                        )
                    assert error.value.status_code == expected_status
                    await db.rollback()

        async with sessions() as db:
            sale_stock = await db.get(Inventory, sale_stock_id)
            other_stock = await db.get(Inventory, other_stock_id)
            movement = await db.scalar(select(InventoryMovement))
            sale = await db.get(Sale, sale_id)
            card_sale = await db.get(Sale, card_sale_id)
            closed_sale = await db.get(Sale, closed_sale_id)
            assert sale_stock.quantity == 2
            assert other_stock.quantity == 20
            assert movement.warehouse_id == sale_warehouse_id
            assert movement.type == MovementType.IN
            assert sale.status == SaleStatus.CANCELLED
            assert card_sale.status == SaleStatus.COMPLETED
            assert closed_sale.status == SaleStatus.COMPLETED
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        try:
            async with cleanup.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            await cleanup.dispose()
