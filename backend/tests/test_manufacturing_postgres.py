"""Manufacturing isolation and concurrent state transitions on disposable PostgreSQL."""
import asyncio
import os
from types import SimpleNamespace
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.manufacturing import cancel_order, confirm_order, complete_order, create_order
from app.models.branch import Branch
from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement
from app.models.manufacturing import BillOfMaterials, BillOfMaterialsLine, ManufacturingOrder, ManufacturingStatus
from app.schemas.manufacturing import ManufacturingOrderIn


def test_manufacturing_isolation_and_concurrent_transitions():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_exercise(url))


async def _exercise(url):
    schema = f"manufacturing_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    user = SimpleNamespace(id=uuid4(), company_id=uuid4())
    branch, other_branch, bom, order, component, finished, component_variant, finished_variant = [uuid4() for _ in range(8)]
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.run_sync(ManufacturingOrder.status.type.create)
            await conn.run_sync(InventoryMovement.type.type.create)
            for model in (Branch, BillOfMaterials, BillOfMaterialsLine, ManufacturingOrder, Inventory, InventoryMovement):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add_all([
                Branch(id=branch, name="A", company_id=user.company_id),
                Branch(id=other_branch, name="B", company_id=uuid4()),
                BillOfMaterials(id=bom, product_id=finished, variant_id=finished_variant, quantity=1, company_id=user.company_id),
                BillOfMaterialsLine(bom_id=bom, component_id=component, variant_id=component_variant, quantity=2, company_id=user.company_id),
                ManufacturingOrder(id=order, bom_id=bom, branch_id=branch, quantity=3, company_id=user.company_id),
                Inventory(product_id=component, variant_id=component_variant, branch_id=branch, company_id=user.company_id, quantity=10, average_cost=4),
                Inventory(product_id=component, branch_id=branch, company_id=user.company_id, quantity=7, average_cost=1),
            ])
        async with sessions() as db:
            with pytest.raises(HTTPException) as exc:
                await create_order(ManufacturingOrderIn(bom_id=bom, branch_id=other_branch, quantity=1), db, user)
            assert exc.value.status_code == 404

        async def run(operation):
            async with sessions() as db:
                try:
                    return await operation(order, db, user)
                except HTTPException as exc:
                    assert exc.status_code == 400
                    return None

        for operation in (confirm_order, complete_order):
            results = await asyncio.gather(run(operation), run(operation))
            assert sum(result is not None for result in results) == 1
        async with sessions() as db:
            assert (await db.get(ManufacturingOrder, order)).status == ManufacturingStatus.DONE
            stock = (await db.scalars(select(Inventory))).all()
            inventory_by_variant = {(row.product_id, row.variant_id): row for row in stock}
            assert {(product_id, variant_id): (row.quantity, row.reserved_quantity)
                    for (product_id, variant_id), row in inventory_by_variant.items()} == {
                (component, component_variant): (4, 0),
                (component, None): (7, 0),
                (finished, finished_variant): (3, 0),
            }
            assert inventory_by_variant[(finished, finished_variant)].average_cost == pytest.approx(8)
            movements = (await db.scalars(select(InventoryMovement).order_by(InventoryMovement.id))).all()
            assert len(movements) == 2
            assert sorted(movement.unit_cost for movement in movements) == [4, 8]
            assert {movement.variant_id for movement in movements} == {component_variant, finished_variant}

        async with sessions() as db:
            cancelled = await create_order(
                ManufacturingOrderIn(bom_id=bom, branch_id=branch, quantity=1), db, user
            )
            cancelled_id = cancelled.id
        async with sessions() as db:
            await confirm_order(cancelled_id, db, user)
        async with sessions() as db:
            cancelled = await cancel_order(cancelled_id, db, user)
            assert cancelled.status == ManufacturingStatus.CANCELLED
        async with sessions() as db:
            component_stock = await db.scalar(select(Inventory).where(
                Inventory.product_id == component, Inventory.variant_id == component_variant
            ))
            assert component_stock.quantity == 4 and component_stock.reserved_quantity == 0
            base_component_stock = await db.scalar(select(Inventory).where(
                Inventory.product_id == component, Inventory.variant_id.is_(None)
            ))
            assert base_component_stock.quantity == 7 and base_component_stock.reserved_quantity == 0
            assert len((await db.scalars(select(InventoryMovement))).all()) == 2
            with pytest.raises(HTTPException):
                await complete_order(cancelled_id, db, user)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
