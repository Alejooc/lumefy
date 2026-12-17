"""Integrated storefront-readiness scenarios on an isolated PostgreSQL schema.

Set LUMEFY_TEST_DATABASE_URL to a disposable PostgreSQL database. The test
creates and drops a private schema; it never uses provider credentials or
contacts payment, DNS, or provisioning services.
"""

import asyncio
import os
import uuid

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable
from types import SimpleNamespace

from app.api.v1.endpoints.storefront import read_storefront_readiness
from app.models.branch import Branch
from app.models.inventory import Inventory
from app.models.product import Product
from app.models.storefront import (
    PublishedProduct,
    StorePaymentGateway,
    Storefront,
    StorefrontDomain,
)
from app.models.warehouse import Warehouse


def test_postgres_storefront_readiness_tracks_sandbox_stock_warehouse_and_primary_domain():
    asyncio.run(_run_readiness_scenarios())


async def _run_readiness_scenarios():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"storefront_ready_{uuid.uuid4().hex}"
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
    company_id, branch_id, warehouse_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    storefront_id, product_id = uuid.uuid4(), uuid.uuid4()
    inventory_id, gateway_id, domain_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    try:
        tables = (
            Storefront.__table__,
            StorefrontDomain.__table__,
            StorePaymentGateway.__table__,
            Branch.__table__,
            Warehouse.__table__,
            Product.__table__,
            PublishedProduct.__table__,
            Inventory.__table__,
        )
        async with engine.begin() as conn:
            for table in tables:
                await conn.run_sync(
                    lambda sync, table=table: sync.execute(
                        CreateTable(table, include_foreign_key_constraints=set())
                    )
                )

        async with sessions() as db:
            branch = Branch(id=branch_id, company_id=company_id, name="Test branch")
            warehouse = Warehouse(
                id=warehouse_id,
                company_id=company_id,
                branch_id=branch_id,
                name="Ecommerce fulfillment",
                code="WEB",
                allows_ecommerce=True,
            )
            storefront = Storefront(
                id=storefront_id,
                company_id=company_id,
                name="Synthetic store",
                slug=f"test-{storefront_id.hex[:8]}",
                is_enabled=True,
                fulfillment_warehouse_id=warehouse_id,
            )
            product = Product(
                id=product_id,
                company_id=company_id,
                name="Synthetic tracked product",
                sku=f"TEST-{product_id.hex[:8]}",
                track_inventory=True,
            )
            published = PublishedProduct(
                company_id=company_id,
                storefront_id=storefront_id,
                product_id=product_id,
                slug=f"product-{product_id.hex[:8]}",
                is_published=True,
            )
            inventory = Inventory(
                id=inventory_id,
                company_id=company_id,
                product_id=product_id,
                branch_id=branch_id,
                warehouse_id=warehouse_id,
                quantity=8,
                reserved_quantity=0,
                average_cost=1,
            )
            gateway = StorePaymentGateway(
                id=gateway_id,
                company_id=company_id,
                storefront_id=storefront_id,
                provider="manual_transfer",
                display_name="Synthetic sandbox",
                is_active=True,
                is_enabled=True,
                is_sandbox=True,
            )
            pending_primary = StorefrontDomain(
                id=domain_id,
                company_id=company_id,
                storefront_id=storefront_id,
                domain="shop.example.test",
                is_primary=True,
                is_verified=False,
            )
            db.add_all((branch, warehouse, storefront, product, published, inventory, gateway, pending_primary))
            await db.commit()

            actor = SimpleNamespace(company_id=company_id, id=uuid.uuid4())

            # An unverified primary custom domain blocks production readiness,
            # while a sandbox walkthrough remains possible on the platform URL.
            readiness = await read_storefront_readiness(storefront_id, db, actor)
            assert readiness["ready"] is False
            assert readiness["sandbox_ready"] is True
            assert readiness["sandbox_payment_gateways"] == 1
            assert readiness["production_payment_gateways"] == 0
            assert readiness["primary_custom_domain"] == "shop.example.test"
            assert readiness["primary_custom_domain_status"] == "pending_verification"
            assert any("dominio personalizado principal" in issue for issue in readiness["issues"])

            # A production gateway is not ready merely because its mode is
            # production; checkout configuration must pass the same validator.
            whatsapp = StorePaymentGateway(
                id=uuid.uuid4(),
                company_id=company_id,
                storefront_id=storefront_id,
                provider="whatsapp",
                display_name="WhatsApp checkout",
                is_active=True,
                is_enabled=True,
                is_sandbox=False,
                extra_config={},
            )
            db.add(whatsapp)
            await db.commit()
            readiness = await read_storefront_readiness(storefront_id, db, actor)
            assert readiness["ready"] is False
            assert readiness["production_payment_gateways"] == 0
            assert any("WhatsApp checkout" in issue for issue in readiness["issues"])

            whatsapp.extra_config = {"whatsapp_number": "+573001234567"}
            await db.commit()
            readiness = await read_storefront_readiness(storefront_id, db, actor)
            assert readiness["production_payment_gateways"] == 1
            assert not any("WhatsApp checkout" in issue for issue in readiness["issues"])
            whatsapp.is_enabled = False
            await db.commit()

            # Secondary pending domains do not block; the primary does only
            # until verified. No DNS or provider call is involved.
            pending_primary.is_primary = False
            secondary = StorefrontDomain(
                company_id=company_id,
                storefront_id=storefront_id,
                domain="secondary.example.test",
                is_primary=False,
                is_verified=False,
            )
            db.add(secondary)
            await db.flush()
            readiness = await read_storefront_readiness(storefront_id, db, actor)
            assert readiness["primary_custom_domain_status"] == "not_configured"
            assert not any("dominio personalizado principal" in issue for issue in readiness["issues"])
            assert readiness["ready"] is False  # Sandbox mode is not production payment readiness.
            assert readiness["sandbox_ready"] is True

            pending_primary.is_primary = True
            pending_primary.is_active = False
            await db.flush()
            readiness = await read_storefront_readiness(storefront_id, db, actor)
            assert readiness["primary_custom_domain_status"] == "not_configured"
            assert not any("dominio personalizado principal" in issue for issue in readiness["issues"])
            assert readiness["sandbox_ready"] is True

            pending_primary.is_active = True
            pending_primary.is_primary = True
            pending_primary.is_verified = True
            readiness = await read_storefront_readiness(storefront_id, db, actor)
            assert readiness["primary_custom_domain_status"] == "verified"
            assert not any("dominio personalizado principal" in issue for issue in readiness["issues"])

            # Missing inventory is a real stock blocker, independent of the
            # pending/verified domain and sandbox payment mode.
            inventory.quantity = 0
            await db.flush()
            readiness = await read_storefront_readiness(storefront_id, db, actor)
            assert readiness["out_of_stock_products"] == 1
            assert readiness["sandbox_ready"] is False
            assert any("no tienen stock" in issue for issue in readiness["issues"])

            # With no fulfillment warehouse, report the configuration error
            # rather than fabricating a product stock-out from an unknown site.
            storefront.fulfillment_warehouse_id = None
            await db.flush()
            readiness = await read_storefront_readiness(storefront_id, db, actor)
            assert readiness["out_of_stock_products"] == 0
            assert readiness["sandbox_ready"] is False
            assert any("Configura una bodega de fulfillment" in issue for issue in readiness["issues"])
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        try:
            async with cleanup.begin() as conn:
                await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            await cleanup.dispose()
