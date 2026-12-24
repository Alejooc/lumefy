import asyncio
import os
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.models.integration import IntegrationOrderLink, IntegrationSource
from app.models.sale import Sale, SaleItem, SaleStatus
from app.models.supplier_product_link import SupplierProductLink
from app.services.supplier_order_dispatch import dispatch_supplier_order, supplier_order_plan, refresh_supplier_order


def test_supplier_orders_split_retry_and_tenant_isolation():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(exercise(url))


async def exercise(url):
    schema = "supplier_dispatch_" + uuid4().hex
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.run_sync(lambda sync: Sale.__table__.c.status.type.create(sync, checkfirst=True))
            for model in (Sale, SaleItem, SupplierProductLink, IntegrationSource, IntegrationOrderLink):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        company, other, product, v1, v2 = (uuid4() for _ in range(5))
        north, south = uuid4(), uuid4()
        config = {"orders": {"mode": "outbound", "export": {
            "sandbox": True, "idempotency_supported": True, "create_path": "/test/orders",
            "status_path": "/test/orders/{id}"}}}
        async with sessions() as db:
            sources = [IntegrationSource(id=uuid4(), company_id=company, name=name, base_url="https://example.test",
                default_supplier_id=supplier, configuration=config, credentials={}, is_active=True)
                for name, supplier in (("Norte", north), ("Sur", south))]
            sale = Sale(id=uuid4(), company_id=company, branch_id=uuid4(), user_id=uuid4(), status=SaleStatus.CONFIRMED)
            db.add_all([*sources, sale])
            await db.flush()
            db.add_all([SaleItem(sale_id=sale.id, company_id=company, product_id=product, variant_id=v,
                                 quantity=2, price=10, total=20) for v in (v1, v2)])
            db.add_all([SupplierProductLink(company_id=company, product_id=product, variant_id=v,
                supplier_id=supplier, supplier_sku=sku, is_preferred=True)
                for v, supplier, sku in ((v1, north, "N-160"), (v2, south, "S-190"))])
            await db.commit()
            _, groups, pending = await supplier_order_plan(db, company, sale.id)
            assert len(groups) == 2 and not pending
            assert {g["lines"][0]["sku"] for g in groups} == {"N-160", "S-190"}
            with pytest.raises(HTTPException) as denied:
                await supplier_order_plan(db, other, sale.id)
            assert denied.value.status_code == 404
            calls = []
            async def remote(url, headers, **kwargs):
                calls.append((headers["Idempotency-Key"], kwargs["json_body"]))
                if len(calls) == 1:
                    raise TimeoutError()
                return 200, {"data": {"id": "provider-1"}}
            with pytest.raises(HTTPException) as failure:
                await dispatch_supplier_order(db, sources[0], sale.id, remote, lambda s, p: p, lambda s: {})
            assert failure.value.status_code == 502
            link = await dispatch_supplier_order(db, sources[0], sale.id, remote, lambda s, p: p, lambda s: {})
            assert link.status == "EXPORTED" and calls[0] == calls[1]
            repeated = await dispatch_supplier_order(db, sources[0], sale.id, remote, lambda s, p: p, lambda s: {})
            assert repeated.id == link.id and len(calls) == 2
            snapshots = iter([
                {"status": "PARTIALLY_SHIPPED", "revision": 2, "packages": [{"id": "pkg-1", "tracking": "TRACK-1"}]},
                {"status": "ACCEPTED", "revision": 1},
                {"status": "ACCEPTED", "revision": 3},
                {"status": "DELIVERED", "revision": 4, "packages": [{"id": "bad", "lines": [{"item_id": "foreign", "quantity": 1}]}]},
                {"status": "DELIVERED", "revision": 4, "packages": [{"id": "pkg-1", "tracking": "TRACK-1",
                    "lines": [{"item_id": groups[0]["lines"][0]["item_id"], "quantity": 2}]}]},
            ])
            async def tracking(url, headers, **kwargs):
                assert url == "/test/orders/provider-1" and kwargs["method"] == "GET"
                return 200, {"data": next(snapshots)}
            await refresh_supplier_order(db, sources[0], link.id, tracking, lambda s, p: p, lambda s: {})
            assert link.provider_status == "PARTIALLY_SHIPPED" and link.raw_payload["packages"][0]["id"] == "pkg-1"
            await refresh_supplier_order(db, sources[0], link.id, tracking, lambda s, p: p, lambda s: {})
            assert link.provider_status == "PARTIALLY_SHIPPED"
            with pytest.raises(HTTPException) as stale:
                await refresh_supplier_order(db, sources[0], link.id, tracking, lambda s, p: p, lambda s: {})
            assert stale.value.status_code == 409
            with pytest.raises(HTTPException) as invalid:
                await refresh_supplier_order(db, sources[0], link.id, tracking, lambda s, p: p, lambda s: {})
            assert invalid.value.status_code == 502
            await refresh_supplier_order(db, sources[0], link.id, tracking, lambda s, p: p, lambda s: {})
            assert link.provider_status == "DELIVERED" and sale.status == SaleStatus.CONFIRMED
            assert link.raw_payload["packages"][0]["lines"][0]["quantity"] == 2
            sale.status = SaleStatus.CANCELLED
            await db.commit()
            with pytest.raises(HTTPException):
                await supplier_order_plan(db, company, sale.id)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
