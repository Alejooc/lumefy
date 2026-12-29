"""Opt-in PostgreSQL tests for the real inventory-transfer endpoint functions.

Set LUMEFY_TEST_DATABASE_URL to a disposable PostgreSQL database. Every test
creates its own random schema and uses synthetic rows only.
"""
import asyncio
import os
import uuid
from datetime import datetime
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.api.v1.endpoints.inventory import _inventory_search, list_inventory_transfers, receive_inventory_transfer
from app.models.inventory import Inventory
from app.models.branch import Branch
from app.models.inventory_movement import InventoryMovement
from app.models.inventory_transfer import InventoryTransfer, InventoryTransferLine, InventoryTransferStatus
from app.schemas.inventory_transfer import InventoryTransferReceive, InventoryTransferReceiveLine


def test_postgres_multi_sku_partial_receipt_and_tenant_isolation():
    asyncio.run(_run_multi_sku_partial_receipt_and_tenant_isolation())


def test_postgres_receipt_rolls_back_all_skus_when_movement_insert_fails():
    asyncio.run(_run_receipt_rollback_on_movement_failure())


def test_postgres_concurrent_receipts_apply_once():
    asyncio.run(_run_concurrent_receipts_apply_once())


def test_postgres_transfer_list_resolves_tenant_scoped_display_names():
    asyncio.run(_run_transfer_list_resolves_tenant_scoped_display_names())


def test_postgres_inventory_search_scopes_variants_and_pages():
    async def run():
        async with _transfer_db() as ctx:
            variant = uuid.uuid4()
            async with ctx.sessions() as db:
                await db.execute(text("ALTER TABLE products ADD COLUMN sku varchar, ADD COLUMN barcode varchar"))
                await db.execute(text("CREATE TABLE product_variants (id uuid PRIMARY KEY, name varchar, sku varchar, barcode varchar)"))
                await db.execute(text("INSERT INTO product_variants VALUES (:id, 'Azul', 'VAR-51', '123456')"), {"id": variant})
                await db.execute(text("UPDATE inventory SET variant_id=:variant, batch_number='LOTE-51' WHERE product_id=:product"),
                                 {"variant": variant, "product": ctx.product_ids[0]})
                await db.commit()
                base = select(Inventory.id).join(Branch, Inventory.branch_id == Branch.id).where(Branch.company_id == ctx.company_id)
                assert len((await db.execute(_inventory_search(base, "VAR-51"))).all()) == 1
                assert len((await db.execute(_inventory_search(base, "123456"))).all()) == 1
                assert len((await db.execute(_inventory_search(base, "LOTE-51"))).all()) == 1
                assert len((await db.execute(_inventory_search(base, "%"))).all()) == 0
                assert len((await db.execute(base.order_by(Inventory.id).offset(1).limit(1))).all()) == 1
                foreign = select(Inventory.id).join(Branch, Inventory.branch_id == Branch.id).where(Branch.company_id == uuid.uuid4())
                assert not (await db.execute(_inventory_search(foreign, "VAR-51"))).all()
    asyncio.run(run())


async def _run_transfer_list_resolves_tenant_scoped_display_names():
    async with _transfer_db(sku_count=1) as dbctx:
        async with dbctx.sessions() as db:
            transfers = await list_inventory_transfers(
                db=db, current_user=SimpleNamespace(company_id=dbctx.company_id),
            )
        transfer = transfers[0]
        assert transfer["source_branch_name"] == "Sucursal origen"
        assert transfer["source_warehouse_name"] == "Bodega origen"
        assert transfer["destination_branch_name"] == "Sucursal destino"
        assert transfer["destination_warehouse_name"] == "Bodega destino"
        assert transfer["lines"][0]["product_name"] == "Producto de prueba 1"


async def _run_multi_sku_partial_receipt_and_tenant_isolation():
    async with _transfer_db() as dbctx:
        transfer_id, company_id, user_id = dbctx.transfer_id, dbctx.company_id, dbctx.user_id
        payload = _receipt(dbctx, [(dbctx.line_ids[0], 2), (dbctx.line_ids[1], 1)])
        async with dbctx.sessions() as db:
            with pytest.raises(HTTPException) as not_found:
                await receive_inventory_transfer(
                    str(transfer_id), payload, db=db,
                    current_user=SimpleNamespace(id=user_id, company_id=uuid.uuid4()),
                )
            assert not_found.value.status_code == 404

        async with dbctx.sessions() as db:
            result = await receive_inventory_transfer(
                str(transfer_id), payload, db=db,
                current_user=SimpleNamespace(id=user_id, company_id=company_id),
            )
            assert result.status == InventoryTransferStatus.PARTIALLY_RECEIVED
            assert {line.product_id: line.received_quantity for line in result.lines} == {
                dbctx.product_ids[0]: 2,
                dbctx.product_ids[1]: 1,
            }
        async with dbctx.sessions() as db:
            stocks = (await db.scalars(select(Inventory))).all()
            assert {stock.product_id: stock.quantity for stock in stocks} == {
                dbctx.product_ids[0]: 2,
                dbctx.product_ids[1]: 1,
            }
            assert await db.scalar(select(func.count()).select_from(InventoryMovement)) == 2


async def _run_receipt_rollback_on_movement_failure():
    async with _transfer_db() as dbctx:
        async with dbctx.engine.begin() as conn:
            await conn.execute(text("""
                CREATE FUNCTION fail_second_transfer_movement() RETURNS trigger AS $$
                BEGIN
                    IF NEW.product_id = '""" + str(dbctx.product_ids[1]) + """'::uuid THEN
                        RAISE EXCEPTION 'synthetic movement failure';
                    END IF;
                    RETURN NEW;
                END;
                $$ LANGUAGE plpgsql
            """))
            await conn.execute(text("""
                CREATE TRIGGER fail_second_transfer_movement_trigger
                BEFORE INSERT ON inventory_movements
                FOR EACH ROW EXECUTE FUNCTION fail_second_transfer_movement()
            """))
        async with dbctx.sessions() as db:
            with pytest.raises(DBAPIError, match="synthetic movement failure"):
                await receive_inventory_transfer(
                    str(dbctx.transfer_id), _receipt(dbctx, [(dbctx.line_ids[0], 2), (dbctx.line_ids[1], 1)]),
                    db=db, current_user=SimpleNamespace(id=dbctx.user_id, company_id=dbctx.company_id),
                )
        async with dbctx.sessions() as db:
            transfer = await db.scalar(select(InventoryTransfer).where(InventoryTransfer.id == dbctx.transfer_id))
            stocks = (await db.scalars(select(Inventory).order_by(Inventory.product_id))).all()
            lines = (await db.scalars(select(InventoryTransferLine))).all()
            assert transfer.status == InventoryTransferStatus.IN_TRANSIT
            assert {line.product_id: line.received_quantity for line in lines} == dict.fromkeys(dbctx.product_ids, 0)
            assert {stock.product_id: stock.quantity for stock in stocks} == dict.fromkeys(dbctx.product_ids, 0)
            assert await db.scalar(select(func.count()).select_from(InventoryMovement)) == 0


async def _run_concurrent_receipts_apply_once():
    async with _transfer_db(sku_count=1) as dbctx:
        gate = asyncio.Barrier(2)

        async def receive_once():
            async with dbctx.sessions() as db:
                await gate.wait()
                try:
                    result = await receive_inventory_transfer(
                        str(dbctx.transfer_id), _receipt(dbctx, [(dbctx.line_ids[0], 5)]),
                        db=db, current_user=SimpleNamespace(id=dbctx.user_id, company_id=dbctx.company_id),
                    )
                    return ("ok", result.status)
                except HTTPException as exc:
                    return ("http", exc.status_code)

        outcomes = await asyncio.wait_for(asyncio.gather(receive_once(), receive_once()), timeout=20)
        assert sorted(outcomes, key=str) == sorted([("ok", InventoryTransferStatus.RECEIVED), ("http", 409)], key=str)
        async with dbctx.sessions() as db:
            stock = await db.scalar(select(Inventory))
            transfer = await db.scalar(select(InventoryTransfer).where(InventoryTransfer.id == dbctx.transfer_id))
            assert stock.quantity == 5
            assert transfer.status == InventoryTransferStatus.RECEIVED
            assert await db.scalar(select(func.count()).select_from(InventoryMovement)) == 1


class _TransferDb:
    def __init__(self, url, schema, admin, engine, sessions, company_id, user_id, transfer_id, product_ids, line_ids,
                 branch_src, branch_dst, warehouse_src, warehouse_dst):
        self.url, self.schema, self.admin, self.engine, self.sessions = url, schema, admin, engine, sessions
        self.company_id, self.user_id, self.transfer_id = company_id, user_id, transfer_id
        self.product_ids, self.line_ids = product_ids, line_ids
        self.branch_src, self.branch_dst = branch_src, branch_dst
        self.warehouse_src, self.warehouse_dst = warehouse_src, warehouse_dst

class _transfer_db:
    def __init__(self, sku_count=2):
        self.sku_count = sku_count
        self.ctx = None

    async def __aenter__(self):
        url = os.getenv("LUMEFY_TEST_DATABASE_URL")
        if not url:
            pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
        schema = f"inv_transfer_{uuid.uuid4().hex}"
        admin = create_async_engine(url)
        async with admin.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
        engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
        sessions = async_sessionmaker(engine, expire_on_commit=False)
        company_id, user_id, transfer_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
        product_ids, line_ids = [uuid.uuid4() for _ in range(self.sku_count)], [uuid.uuid4() for _ in range(self.sku_count)]
        branch_src, branch_dst, warehouse_src, warehouse_dst = [uuid.uuid4() for _ in range(4)]
        now = datetime.utcnow()
        async with engine.begin() as conn:
            await conn.execute(text("CREATE TYPE inventorytransferstatus AS ENUM ('DRAFT','IN_TRANSIT','PARTIALLY_RECEIVED','RECEIVED','CANCELLED')"))
            await conn.execute(text("CREATE TYPE movementtype AS ENUM ('IN','OUT','ADJ','TRF','RESERVE','RELEASE')"))
            await conn.execute(text("CREATE TABLE products (id uuid PRIMARY KEY, company_id uuid NOT NULL, name varchar NOT NULL)"))
            await conn.execute(text("CREATE TABLE branches (id uuid PRIMARY KEY, company_id uuid NOT NULL, name varchar NOT NULL)"))
            await conn.execute(text("CREATE TABLE warehouses (id uuid PRIMARY KEY, company_id uuid NOT NULL, name varchar NOT NULL)"))
            await conn.execute(text("""
                CREATE TABLE inventory_transfers (
                    id uuid PRIMARY KEY, created_at timestamp NOT NULL, updated_at timestamp NOT NULL,
                    is_active boolean NOT NULL, created_by_id uuid, updated_by_id uuid, company_id uuid,
                    code varchar(40) NOT NULL, source_branch_id uuid NOT NULL, source_warehouse_id uuid NOT NULL,
                    destination_branch_id uuid NOT NULL, destination_warehouse_id uuid NOT NULL,
                    status inventorytransferstatus NOT NULL, notes varchar, dispatched_by_id uuid, received_by_id uuid,
                    dispatched_at timestamp, received_at timestamp, cancelled_at timestamp
                )
            """))
            await conn.execute(text("""
                CREATE TABLE inventory_transfer_lines (
                    id uuid PRIMARY KEY, created_at timestamp NOT NULL, updated_at timestamp NOT NULL,
                    is_active boolean NOT NULL, created_by_id uuid, updated_by_id uuid, company_id uuid,
                    transfer_id uuid NOT NULL, product_id uuid NOT NULL, variant_id uuid,
                    quantity double precision NOT NULL, received_quantity double precision NOT NULL, unit_cost double precision NOT NULL
                )
            """))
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
            await conn.execute(text("INSERT INTO products (id, company_id, name) VALUES " + ",".join(
                f"('{p}','{company_id}','Producto de prueba {index + 1}')" for index, p in enumerate(product_ids)
            )))
            await conn.execute(text("INSERT INTO branches (id, company_id, name) VALUES (:src,:company,'Sucursal origen'),(:dst,:company,'Sucursal destino')"),
                               {"src": branch_src, "dst": branch_dst, "company": company_id})
            await conn.execute(text("INSERT INTO warehouses (id, company_id, name) VALUES (:src,:company,'Bodega origen'),(:dst,:company,'Bodega destino')"),
                               {"src": warehouse_src, "dst": warehouse_dst, "company": company_id})
            await conn.execute(text("""
                INSERT INTO inventory_transfers
                    (id,created_at,updated_at,is_active,company_id,code,source_branch_id,source_warehouse_id,
                     destination_branch_id,destination_warehouse_id,status)
                VALUES (:id,:now,:now,true,:company,'PG-TRANSFER',:srcb,:srcw,:dstb,:dstw,'IN_TRANSIT')
            """), {"id": transfer_id, "now": now, "company": company_id, "srcb": branch_src, "srcw": warehouse_src, "dstb": branch_dst, "dstw": warehouse_dst})
            for product_id, line_id in zip(product_ids, line_ids):
                await conn.execute(text("""
                    INSERT INTO inventory_transfer_lines
                    (id,created_at,updated_at,is_active,company_id,transfer_id,product_id,quantity,received_quantity,unit_cost)
                    VALUES (:id,:now,:now,true,:company,:transfer,:product,5,0,3.25)
                """), {"id": line_id, "now": now, "company": company_id, "transfer": transfer_id, "product": product_id})
                await conn.execute(text("""
                    INSERT INTO inventory
                    (id,created_at,updated_at,is_active,company_id,product_id,branch_id,warehouse_id,quantity,reserved_quantity,average_cost)
                    VALUES (:id,:now,:now,true,:company,:product,:branch,:warehouse,0,0,2.5)
                """), {"id": uuid.uuid4(), "now": now, "company": company_id, "product": product_id, "branch": branch_dst, "warehouse": warehouse_dst})
        self.ctx = _TransferDb(url, schema, admin, engine, sessions, company_id, user_id, transfer_id, product_ids,
                               line_ids, branch_src, branch_dst, warehouse_src, warehouse_dst)
        return self.ctx

    async def __aexit__(self, exc_type, exc, tb):
        if self.ctx:
            await self.ctx.engine.dispose()
            async with self.ctx.admin.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{self.ctx.schema}" CASCADE'))
            await self.ctx.admin.dispose()


def _receipt(dbctx, items):
    return InventoryTransferReceive(lines=[InventoryTransferReceiveLine(line_id=line_id, quantity=quantity) for line_id, quantity in items])
