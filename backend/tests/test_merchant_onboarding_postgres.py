import asyncio
import os
from types import SimpleNamespace
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.models.app_definition import AppDefinition
from app.models.company_app_install import CompanyAppInstall
from app.models.branch import Branch
from app.models.warehouse import Warehouse
from app.models.product import Product
from app.models.sale import Sale, SaleStatus
from app.models.storefront import Storefront, PublishedProduct, StorefrontDomain, StorePaymentGateway
from app.services.merchant_onboarding import merchant_onboarding
from app.api.v1.endpoints.storefront import _primary_public_domain


def test_onboarding_reads_tenant_data_and_permissions():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(exercise(url))


async def exercise(url):
    schema = f"onboarding_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company, other, store, app, product = (uuid4() for _ in range(5))

    def user(permissions):
        return SimpleNamespace(company_id=company, is_superuser=False,
                               role=SimpleNamespace(permissions=permissions))

    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.run_sync(Sale.status.type.create)
            for table in (AppDefinition, CompanyAppInstall, Branch, Warehouse, Product, Sale, Storefront,
                          PublishedProduct, StorefrontDomain, StorePaymentGateway):
                await conn.execute(CreateTable(table.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add(AppDefinition(id=app, slug="ecommerce", name="Tienda"))
            db.add(CompanyAppInstall(company_id=company, app_id=app, is_enabled=True))
            db.add(Branch(company_id=company, name="Sucursal"))
            db.add(Product(id=product, company_id=company, name="Producto", price=10))
            db.add(Storefront(id=store, company_id=company, name="Tienda", slug="demo", is_enabled=True))
            db.add(PublishedProduct(storefront_id=store, product_id=product, slug="producto"))
            db.add(StorePaymentGateway(storefront_id=store, provider="demo", display_name="Prueba",
                                       is_enabled=True, is_sandbox=True))
            db.add(Sale(company_id=other, branch_id=uuid4(), user_id=uuid4(), status=SaleStatus.COMPLETED))
        async with sessions() as db:
            result = {s["id"]: s["done"] for s in await merchant_onboarding(db, user({"all": True}))}
            assert result == {"branch": True, "warehouse": False, "product": True, "price": True, "publication": True,
                              "domain": False, "payments": False, "first_sale": False}
            assert await merchant_onboarding(db, user({"manage_sales": True})) == [
                {"id": "first_sale", "done": False}]
            assert await merchant_onboarding(db, user({})) == []
            assert await _primary_public_domain(db, store) is None
        async with sessions.begin() as db:
            db.add(StorefrontDomain(storefront_id=store, domain="demo.example.test", is_primary=True,
                                    is_verified=True, provisioning_status="ACTIVE"))
            db.add(StorefrontDomain(storefront_id=store, domain="www.example.test", is_primary=True,
                                    is_verified=False, provisioning_status="PENDING_VERIFICATION"))
        async with sessions() as db:
            assert await _primary_public_domain(db, store) == "demo.example.test"
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
