"""Authenticated commercial flow against a private PostgreSQL schema."""
import asyncio
import json
import os
import uuid
from pathlib import Path
from unittest.mock import AsyncMock, patch
from datetime import datetime, timedelta, timezone
from urllib.parse import urlencode, urlsplit
from uuid import UUID, uuid4
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from app.core.validation_errors import request_validation_error_handler
from sqlalchemy import Enum, event, func, select, text, delete
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.main import app as registered_app  # Register all mapped models.
from app.api.v1.endpoints.audit import router as audit_router
from app.api.v1.endpoints.notifications import router as notifications_router
from app.api.v1.endpoints.notification_admin import router as notification_admin_router
from app.api.v1.endpoints.plans import router as plans_router
from app.api.v1.endpoints.system import router as system_router
from app.models.notification import Notification
from app.api.v1.endpoints.branches import router as branches_router
from app.api.v1.endpoints.companies import router as companies_router
from app.api.v1.endpoints.inventory_locations import router as locations_router
from app.api.v1.endpoints.storefront_coupons import router as coupons_router
from app.api.v1.endpoints.storefront_promotions import router as promotions_router
from app.api.v1.endpoints.invoices import router as invoices_router
from app.api.v1.endpoints.inventory import router as inventory_router
from app.core.auth import create_access_token
from seed_roles import DEFAULT_ROLE_TEMPLATES
from app.api.v1.endpoints.pricelists import router as pricelists_router
from app.api.v1.endpoints.brands import router as brands_router
from app.api.v1.endpoints.categories import router as categories_router
from app.api.v1.endpoints.units_of_measure import router as units_router
from app.api.v1.endpoints.admin_users import router as admin_users_router
from app.api.v1.endpoints.apps import router as apps_router
from app.api.v1.endpoints.products import router as products_router, _purge_catalog_dependencies
from app.api.v1.endpoints.warehouses import router as warehouses_router
from app.api.v1.endpoints.procurement import router as procurement_router
from app.api.v1.endpoints.search import router as search_router
from app.api.v1.endpoints.accounting import router as accounting_router
from app.models.accounting import ChartAccount, JournalEntry, JournalEntryStatus
from app.api.v1.endpoints.stock_take import router as stock_take_router
from app.api.v1.endpoints.sales import router as sales_router
from app.api.v1.endpoints.admin import router as admin_router
from app.api.v1.endpoints.clients import router as clients_router
from app.api.v1.endpoints.opportunities import router as opportunities_router
from app.api.v1.endpoints.dashboard import router as dashboard_router
from app.api.v1.endpoints.logistics import router as logistics_router
from app.api.v1.endpoints.pos import router as pos_router
from app.api.v1.endpoints.purchases import router as purchases_router
from app.api.v1.endpoints.returns import router as returns_router
from app.api.v1.endpoints.reports import router as reports_router
from app.api.v1.endpoints.suppliers import router as suppliers_router
from app.api.v1.endpoints.supplier_product_links import router as supplier_product_links_router
from app.api.v1.endpoints.integrations import router as integrations_router
from app.api.v1.endpoints.login import router as login_router
from app.api.v1.endpoints.manufacturing import router as manufacturing_router
from app.api.v1.endpoints.storefront import router as storefront_router
from app.core.database import Base, get_db
from app.core.rate_limit import limiter
from app.core.security import get_password_hash
from app.models.branch import Branch
from app.models.app_definition import AppDefinition
from app.models.company_app_install import CompanyAppInstall
from app.models.company import Company
from app.models.client import Client
from app.models.pricelist import PriceList
from app.models.pricelist_item import PriceListItem
from app.models.plan import Plan
from app.models.saas_billing import SaaSBillingRecord
from app.models.inventory import Inventory
from app.models.inventory_lot import InventoryLot
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.pos_checkout_request import POSCheckoutRequest
from app.models.payment_request import PaymentRequestRecord
from app.models.role import Role
from app.models.sale import Sale, SaleItem
from app.models.sale import SaleStatus
from app.models.logistics import SalePackage
from app.models.storefront_customer import StorefrontCustomerAccount
from app.api.v1.endpoints.storefront import _create_storefront_access_token
from app.models.return_order import ReturnOrder
from app.models.supplier import Supplier
from app.models.account_ledger import AccountLedger, LedgerType, PartnerType
from app.models.integration import IntegrationSource, IntegrationSyncRun, IntegrationOrderLink, IntegrationRecordLink
from app.models.app_definition import AppDefinition
from app.models.supplier_product_link import SupplierProductLink
from app.models.storefront import Storefront, StorefrontOrder, PublishedProduct, StorePaymentGateway
from app.models.user import User
from app.models.warehouse import Warehouse
from app.services.integration_inventory_writer import InventorySnapshotWriter


async def request(app, method, url, token, body=None, *, form=False, idempotency_key=None, multipart=None):
    parsed = urlsplit(url)
    data = (urlencode(body) if form else json.dumps(body)).encode() if body is not None else b""
    content_type = b"application/x-www-form-urlencoded" if form else b"application/json"
    if multipart is not None:
        filename, content = multipart
        boundary = "lumefy-test-boundary"
        data = (f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{filename}"'
                '\r\nContent-Type: text/csv\r\n\r\n').encode() + content + f"\r\n--{boundary}--\r\n".encode()
        content_type = f"multipart/form-data; boundary={boundary}".encode()
    messages = []

    async def receive():
        return {"type": "http.request", "body": data, "more_body": False}

    async def send(message):
        messages.append(message)

    await app({
        "type": "http", "asgi": {"version": "3.0", "spec_version": "2.4"},
        "http_version": "1.1", "method": method, "scheme": "http",
        "path": parsed.path, "raw_path": parsed.path.encode(), "query_string": parsed.query.encode(),
        "root_path": "", "server": ("test", 80), "client": ("127.0.0.1", 12345),
        "headers": ([(b"authorization", f"Bearer {token}".encode())] if token else []) +
                   ([(b"idempotency-key", idempotency_key.encode())] if idempotency_key else []) +
                   [(b"content-type", content_type)],
    }, receive, send)
    status = next(m["status"] for m in messages if m["type"] == "http.response.start")
    payload = b"".join(m.get("body", b"") for m in messages if m["type"] == "http.response.body")
    response_headers = dict(next(m for m in messages if m["type"] == "http.response.start").get("headers", []))
    if response_headers.get(b"content-type", b"").startswith((b"application/pdf", b"text/csv", b"application/vnd.openxmlformats")):
        return status, {"content": payload, "headers": response_headers}
    return status, json.loads(payload)


def test_authenticated_commercial_creation_and_isolation():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(exercise(url))


async def exercise(url):
    schema = "commercial_http_" + uuid4().hex
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    app = FastAPI()
    app.add_exception_handler(RequestValidationError, request_validation_error_handler)
    app.state.limiter = limiter
    app.include_router(audit_router, prefix="/audit")
    app.include_router(notifications_router, prefix="/notifications")
    app.include_router(notification_admin_router, prefix="/notification-admin")
    app.include_router(plans_router, prefix="/plans")
    app.include_router(system_router, prefix="/system")
    app.include_router(branches_router, prefix="/branches")
    app.include_router(companies_router, prefix="/companies")
    app.include_router(locations_router, prefix="/inventory-locations")
    app.include_router(coupons_router, prefix="/coupons")
    app.include_router(promotions_router, prefix="/promotions")
    app.include_router(invoices_router, prefix="/invoices")
    app.include_router(inventory_router, prefix="/inventory")
    app.include_router(login_router)
    app.include_router(admin_router, prefix="/admin")
    app.include_router(sales_router, prefix="/sales")
    app.include_router(stock_take_router, prefix="/stock-take")
    app.include_router(accounting_router, prefix="/accounting")
    app.include_router(search_router, prefix="/search")
    app.include_router(procurement_router, prefix="/procurement")
    app.include_router(warehouses_router, prefix="/warehouses")
    app.include_router(products_router, prefix="/products")
    app.include_router(apps_router, prefix="/apps")
    app.include_router(admin_users_router, prefix="/admin/users")
    app.include_router(pricelists_router, prefix="/pricelists")
    app.include_router(brands_router, prefix="/brands")
    app.include_router(categories_router, prefix="/categories")
    app.include_router(units_router, prefix="/units-of-measure")
    app.include_router(clients_router, prefix="/clients")
    app.include_router(opportunities_router, prefix="/opportunities")
    app.include_router(dashboard_router, prefix="/dashboard")
    app.include_router(logistics_router, prefix="/logistics")
    app.include_router(pos_router, prefix="/pos")
    app.include_router(purchases_router, prefix="/purchases")
    app.include_router(returns_router, prefix="/returns")
    app.include_router(reports_router, prefix="/reports")
    app.include_router(suppliers_router, prefix="/suppliers")
    app.include_router(supplier_product_links_router, prefix="/supplier-product-links")
    app.include_router(integrations_router, prefix="/integrations")
    app.include_router(storefront_router, prefix="/storefront")
    app.include_router(manufacturing_router, prefix="/manufacturing")

    async def database():
        async with sessions() as db:
            yield db

    from app.core.config import settings
    previous_mail_delivery = settings.MAIL_DELIVERY_ENABLED
    settings.MAIL_DELIVERY_ENABLED = False
    app.dependency_overrides[get_db] = database
    company, other, role, branch, foreign_branch, warehouse, product, foreign_product, pos_app, foreign_role = (uuid4() for _ in range(10))
    second_warehouse, zero_cost_product = uuid4(), uuid4()
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.execute(text("CREATE EXTENSION IF NOT EXISTS unaccent WITH SCHEMA public"))
            await conn.execute(text("""CREATE FUNCTION lumefy_unaccent(text) RETURNS text
                LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$ SELECT public.unaccent($1) $$"""))
            # Isolate endpoint behavior; migration constraints are verified separately.
            enum_names = set()
            for table in Base.metadata.tables.values():
                for column in table.columns:
                    if isinstance(column.type, Enum) and column.type.name not in enum_names:
                        enum_names.add(column.type.name)
                        enum_type = column.type.dialect_impl(conn.dialect)
                        await conn.run_sync(enum_type.create, checkfirst=True)
            for table in Base.metadata.tables.values():
                await conn.execute(CreateTable(table, include_foreign_key_constraints=[]))
            for index in Inventory.__table__.indexes:
                if index.name == "uq_inventory_stock_identity":
                    await conn.run_sync(index.create)
            for index in SupplierProductLink.__table__.indexes:
                if index.name and index.name.startswith('uq_supplier_product_link_'):
                    await conn.run_sync(index.create)
            for index in POSCheckoutRequest.__table__.indexes:
                await conn.run_sync(index.create)
            for index in PaymentRequestRecord.__table__.indexes:
                await conn.run_sync(index.create)
        async with sessions.begin() as db:
            db.add_all([Company(id=company, name="Empresa A"), Company(id=other, name="Empresa B"),
                        Role(id=role, name="Ventas", company_id=company,
                             permissions={"create_sales": True, "view_sales": True, "manage_sales": True, "manage_clients": True,
                                          "view_reports": True, "manage_company": True, "view_inventory": True, "view_products": True,
                                          "pos_access": True, "manage_inventory": True}),
                        Role(id=foreign_role, name="Ventas ajena", company_id=other, permissions={"manage_sales": True, "view_sales": True, "view_products": True}),
                        User(email="foreign-editor@example.com", hashed_password=get_password_hash("test-password"),
                             company_id=other, role_id=foreign_role),
                        AppDefinition(id=pos_app, slug="pos_module", name="POS"),
                        AppDefinition(id=uuid4(), slug="ecommerce", name="Ecommerce"),
                        CompanyAppInstall(company_id=company, app_id=pos_app, is_enabled=True,
                                          granted_scopes=["sales:create"]),
                        User(email="seller@example.com", hashed_password=get_password_hash("test-password"),
                             company_id=company, role_id=role),
                        Branch(id=branch, name="A", company_id=company),
                        Branch(id=foreign_branch, name="B", company_id=other),
                        Warehouse(id=warehouse, name="Bodega A", code="A", branch_id=branch, company_id=company, is_default=True),
                        Warehouse(id=second_warehouse, name="Bodega B", code="B", branch_id=branch, company_id=company),
                        Product(id=product, name="Producto A", price=40, cost=10, company_id=company),
                        Product(id=foreign_product, name="Producto B", price=20, cost=10, company_id=other),
                        Product(id=zero_cost_product, name="Producto costo cero", price=40, cost=0, company_id=company),
                        Inventory(product_id=product, branch_id=branch, warehouse_id=warehouse,
                                  company_id=company, quantity=10, average_cost=20),
                        Inventory(product_id=zero_cost_product, branch_id=branch, warehouse_id=second_warehouse,
                                  company_id=company, quantity=3, average_cost=0),
                        Inventory(product_id=foreign_product, branch_id=foreign_branch, warehouse_id=None,
                                  company_id=other, quantity=2, average_cost=30)])
        await verify_role_http_matrix(sessions, app, company)
        code, _ = await request(app, "POST", "/login/access-token", "", {
            "username": "seller@example.com", "password": "incorrect"
        }, form=True)
        assert code == 400
        code, login = await request(app, "POST", "/login/access-token", "", {
            "username": "seller@example.com", "password": "test-password"
        }, form=True)
        assert code == 200, login
        token = login["access_token"]
        code, branch_detail = await request(app, "GET", f"/branches/{branch}", token)
        assert code == 200 and branch_detail["id"] == str(branch)
        code, _ = await request(app, "GET", f"/branches/{foreign_branch}", token)
        assert code == 404
        code, branch_search = await request(app, "GET", "/branches/?search=A&limit=1", token)
        assert code == 200 and [item["id"] for item in branch_search] == [str(branch)]
        code, branch_search = await request(app, "GET", "/branches/?search=B&limit=1", token)
        assert code == 200 and branch_search == []
        code, branch_page = await request(app, "GET", "/branches/?skip=1&limit=1", token)
        assert code == 200 and branch_page == []
        # PM02: multiple supplier offers stay attached to one catalog product,
        # while variant offers and legacy supplier_id remain company-scoped.
        local_supplier, second_supplier, foreign_supplier, supplier_product = uuid4(), uuid4(), uuid4(), uuid4()
        offer_variant, inactive_offer_variant = uuid4(), uuid4()
        async with sessions.begin() as db:
            db.add_all([
                Supplier(id=local_supplier, company_id=company, name="Distribuidora Norte"),
                Supplier(id=second_supplier, company_id=company, name="Distribuidora Sur"),
                Supplier(id=foreign_supplier, company_id=other, name="Proveedor ajeno"),
                Product(id=supplier_product, company_id=company, name="Producto con ofertas múltiples", price=30),
                ProductVariant(id=offer_variant, product_id=supplier_product, company_id=company, name="Variante 160"),
                ProductVariant(id=inactive_offer_variant, product_id=supplier_product, company_id=company, name="Variante archivada", is_active=False),
            ])
        code, connector_contract = await request(app, "GET", "/integrations/connectors", token)
        assert code == 200 and {item["provider_key"] for item in connector_contract} == {"custom_rest", "eleganthome"}
        custom_contract = next(item for item in connector_contract if item["provider_key"] == "custom_rest")
        assert custom_contract["version"] and "catalog" in custom_contract["entities"]
        assert custom_contract["endpoint_templates"]["catalog"] == "/products"
        assert "cursor" in custom_contract["pagination_modes"] and custom_contract["limits"]["page_size_max"] == 500
        assert "catalog.updated" in custom_contract["webhook_events"] and "pagination_mode" in custom_contract["configuration_schema"]
        code, available_suppliers = await request(app, "GET", "/integrations/available-suppliers", token)
        assert code == 200 and {item["id"] for item in available_suppliers} == {str(local_supplier), str(second_supplier)}
        from app.models.purchase import PurchaseOrder, PurchaseStatus
        supplier_purchase_id = uuid4()
        async with sessions.begin() as db:
            db.add(PurchaseOrder(
                id=supplier_purchase_id, company_id=company, supplier_id=local_supplier,
                status=PurchaseStatus.DRAFT, total_amount=45,
            ))
        code, supplier_purchases = await request(app, "GET", f"/purchases/?supplier_id={local_supplier}", token)
        assert code == 200 and [row["id"] for row in supplier_purchases] == [str(supplier_purchase_id)], supplier_purchases
        # Angular SupplierService calls the collection endpoint without a
        # trailing slash. Keep Authorization on that direct route (a 307
        # redirect can strip it in browsers across origins/ports).
        code, listed_suppliers = await request(app, "GET", "/suppliers?skip=0&limit=100", token)
        assert code == 200 and {item["id"] for item in listed_suppliers} >= {str(local_supplier), str(second_supplier)}
        code, quick_supplier = await request(app, "POST", "/suppliers", token, {
            "name": "Proveedor alta directa PM03",
        })
        assert code == 200 and quick_supplier["name"] == "Proveedor alta directa PM03", quick_supplier
        code, company_brands = await request(app, "GET", "/brands", token)
        assert code == 200 and isinstance(company_brands, list), company_brands
        from app.models.brand import Brand
        from app.models.category import Category
        from app.models.unit_of_measure import UnitOfMeasure
        async with sessions.begin() as db:
            db.add_all([Brand(company_id=company, name="Marca Ágil QA"), Brand(company_id=company, name="Marca Azul QA"),
                        Brand(company_id=other, name="Marca Ágil ajena"),
                        UnitOfMeasure(company_id=company, name="Kilógramo QA", abbreviation="kg"),
                        UnitOfMeasure(company_id=other, name="Kilógramo ajeno", abbreviation="kg"),
                        Category(company_id=company, name="Categoría Ágil QA"),
                        Category(company_id=other, name="Categoría Ágil ajena")])
        code, brands_page = await request(app, "GET", "/brands?search=marca%20agil&limit=1", token)
        assert code == 200 and [row["name"] for row in brands_page] == ["Marca Ágil QA"], brands_page
        code, brand_detail = await request(app, "GET", "/brands/" + brands_page[0]["id"], token)
        assert code == 200 and brand_detail["id"] == brands_page[0]["id"]
        other_token = create_access_token({"sub": "foreign-editor@example.com", "auth_version": 0})
        other_code, _ = await request(app, "GET", "/brands/" + brands_page[0]["id"], other_token)
        assert other_code == 404
        code, units_page = await request(app, "GET", "/units-of-measure?search=kilogramo&limit=1", token)
        assert code == 200 and [row["name"] for row in units_page] == ["Kilógramo QA"], units_page
        code, categories_page = await request(app, "GET", "/categories?search=categoria%20agil&limit=1", token)
        assert code == 200 and [row["name"] for row in categories_page] == ["Categoría Ágil QA"], categories_page
        code, invalid_categories = await request(app, "GET", "/categories?skip=-1", token)
        assert code == 422, invalid_categories
        code, invalid_page = await request(app, "GET", "/brands?limit=201", token)
        assert code == 422, invalid_page
        for endpoint in ("/categories", "/units-of-measure", "/products"):
            code, payload = await request(app, "GET", endpoint, token)
            assert code == 200 and isinstance(payload, list), (endpoint, code, payload)
        with patch("app.api.v1.endpoints.integrations.validate_source"):
            with patch("app.api.v1.endpoints.integrations.test_source", new=AsyncMock(return_value={
                "success": False, "status_code": 502, "message": "Proveedor sintético no disponible", "sample_count": 0,
            })):
                code, draft_test = await request(app, "POST", "/integrations/test-draft", token, {
                    "name": "Configuración temporal", "provider_key": "custom_rest", "source_type": "REST",
                    "base_url": "https://draft.invalid", "auth_type": "bearer",
                    "credentials": {"token": "draft-secret"}, "configuration": {},
                })
                assert code == 200 and draft_test["success"] is False and draft_test["status_code"] == 502, draft_test
            async with sessions() as db:
                assert await db.scalar(select(func.count()).select_from(IntegrationSource).where(
                    IntegrationSource.company_id == company, IntegrationSource.name == "Configuración temporal"
                )) == 0
            code, source = await request(app, "POST", "/integrations/sources", token, {
                "name": "REST sintético Hogar", "provider_key": "custom_rest", "source_type": "REST",
                "base_url": "https://provider.invalid", "auth_type": "none",
                "configuration": {}, "default_supplier_id": str(local_supplier),
            })
            assert code == 201 and source["default_supplier_id"] == str(local_supplier), source
            code, second_source = await request(app, "POST", "/integrations/sources", token, {
                "name": "Segundo catálogo ficticio", "provider_key": "custom_rest", "source_type": "REST",
                "base_url": "https://api.vendor.test", "auth_type": "bearer",
                "credentials": {"token": "never-return-this"},
                "configuration": {"endpoints": {"products": {"path": "/v3/items", "data_path": "results",
                    "pagination": {"enabled": True, "type": "cursor", "cursor_param": "after",
                                   "next_cursor_path": "paging.next", "per_page_param": "limit"}}}},
            })
            assert code == 201 and second_source["provider_key"] == "custom_rest", second_source
            assert second_source["credentials_configured"] and "credentials" not in second_source
            code, company_sources = await request(app, "GET", "/integrations/sources", token)
            assert code == 200 and {source_row["id"] for source_row in company_sources} >= {
                source["id"], second_source["id"]
            }, company_sources
            code, foreign_source = await request(app, "POST", "/integrations/sources", token, {
                "name": "REST ajeno", "provider_key": "custom_rest", "source_type": "REST",
                "base_url": "https://provider.invalid", "auth_type": "none",
                "configuration": {}, "default_supplier_id": str(foreign_supplier),
            })
            assert code == 404, foreign_source
        code, first_offer = await request(app, "POST", "/supplier-product-links/", token, {
            "supplier_id": str(local_supplier), "product_id": str(supplier_product), "supplier_sku": "N-160",
            "unit_cost": 12.5, "currency": "mxn", "is_preferred": True,
        })
        assert code == 201, first_offer
        missing_currency = {"supplier_id": str(local_supplier), "product_id": str(supplier_product), "unit_cost": 45000}
        code, _ = await request(app, "POST", "/supplier-product-links/", token, missing_currency)
        assert code == 422
        for currency in ("COP", "MXN", "USD"):
            code, changed = await request(app, "PATCH", f"/supplier-product-links/{first_offer['id']}", token,
                                          {"unit_cost": 45000, "currency": currency})
            assert code == 200 and changed["currency"] == currency and changed["unit_cost"] == 45000
        code, _ = await request(app, "PATCH", f"/supplier-product-links/{first_offer['id']}", token, {"currency": None})
        assert code == 422
        code, _ = await request(app, "PATCH", f"/supplier-product-links/{first_offer['id']}", token,
                                {"supplier_sku": "obsolete", "expected_updated_at": "2000-01-01T00:00:00"})
        assert code == 409
        code, second_offer = await request(app, "POST", "/supplier-product-links/", token, {
            "supplier_id": str(second_supplier), "product_id": str(supplier_product), "supplier_sku": "S-160",
            "unit_cost": 13, "currency": "MXN",
        })
        assert code == 201 and first_offer["is_preferred"] and not second_offer["is_preferred"], (first_offer, second_offer)
        code, variant_offer = await request(app, "POST", "/supplier-product-links/", token, {
            "supplier_id": str(second_supplier), "product_id": str(supplier_product), "variant_id": str(offer_variant),
            "supplier_sku": "S-V160", "unit_cost": 14, "currency": "COP",
        })
        assert code == 201, variant_offer
        code, inactive_variant_offer = await request(app, "POST", "/supplier-product-links/", token, {
            "supplier_id": str(second_supplier), "product_id": str(supplier_product), "variant_id": str(inactive_offer_variant),
            "supplier_sku": "S-ARCHIVED", "unit_cost": 14, "currency": "COP",
        })
        assert code == 404 and "Variante" in inactive_variant_offer["detail"], inactive_variant_offer
        code, offers = await request(app, "GET", f"/supplier-product-links/?product_id={supplier_product}", token)
        assert code == 200 and len(offers) == 3, offers
        assert {offer["supplier_id"] for offer in offers} == {str(local_supplier), str(second_supplier)}
        code, offer_page = await request(app, "GET", f"/supplier-product-links/?product_id={supplier_product}&skip=1&limit=1", token)
        assert code == 200 and [r["id"] for r in offer_page] == [offers[1]["id"]], offer_page
        async with sessions.begin() as db:
            db.add_all([AccountLedger(company_id=company, partner_id=local_supplier, partner_type=PartnerType.SUPPLIER,
                                      type=LedgerType.CHARGE, amount=10, balance_after=10 * (i + 1), description=f"Cargo QA {i}")
                        for i in range(3)])
        code, statement_first = await request(app, "GET", f"/suppliers/{local_supplier}/statement?skip=0&limit=1", token)
        code2, statement_next = await request(app, "GET", f"/suppliers/{local_supplier}/statement?skip=1&limit=1", token)
        assert code == code2 == 200 and len(statement_first["entries"]) == len(statement_next["entries"]) == 1
        assert statement_first["entries"][0]["id"] != statement_next["entries"][0]["id"]
        code, found_entries = await request(app, "GET", f"/suppliers/{local_supplier}/statement?search=Cargo%20QA%201", token)
        assert code == 200 and [e["description"] for e in found_entries["entries"]] == ["Cargo QA 1"]
        code, found_offers = await request(app, "GET", f"/supplier-product-links/?product_id={supplier_product}&search=S-V160", token)
        assert code == 200 and [o["id"] for o in found_offers] == [variant_offer["id"]]
        code, _ = await request(app, "GET", f"/suppliers/{foreign_supplier}/statement?limit=1", token)
        assert code == 404

        async with sessions() as db:
            assert await db.scalar(select(Product.supplier_id).where(Product.id == supplier_product)) == local_supplier
        code, promoted_offer = await request(app, "PATCH", f"/supplier-product-links/{second_offer['id']}", token, {
            "is_preferred": True,
        })
        assert code == 200 and promoted_offer["is_preferred"], promoted_offer
        async with sessions() as db:
            refreshed_product = await db.get(Product, supplier_product)
            assert refreshed_product.supplier_id == second_supplier
            preferred_ids = (await db.execute(select(SupplierProductLink.supplier_id).where(
                SupplierProductLink.product_id == supplier_product,
                SupplierProductLink.variant_id.is_(None),
                SupplierProductLink.is_active == True,
                SupplierProductLink.is_preferred == True,
            ))).scalars().all()
            assert preferred_ids == [second_supplier]
        code, deactivated_offer = await request(app, "PATCH", f"/supplier-product-links/{second_offer['id']}", token, {
            "is_active": False,
        })
        assert code == 200 and not deactivated_offer["is_active"], deactivated_offer
        async with sessions() as db:
            refreshed_product = await db.get(Product, supplier_product)
            assert refreshed_product.supplier_id == local_supplier
        code, foreign_offer = await request(app, "POST", "/supplier-product-links/", token, {
            "supplier_id": str(foreign_supplier), "product_id": str(supplier_product),
        })
        assert code == 404, foreign_offer
        code, _ = await request(app, "POST", "/supplier-product-links/", token, {
            "supplier_id": str(local_supplier), "product_id": str(foreign_product),
        })
        assert code == 404
        report_value_status, report_value = await request(app, "GET", "/reports/inventory-value", token)
        inventory_value_status, inventory_value = await request(app, "GET", f"/inventory/valuation?branch_id={branch}", token)
        assert report_value_status == inventory_value_status == 200
        assert report_value["total_items"] == 13 and report_value["total_value"] == 200
        assert inventory_value["total_value"] == 200, (report_value, inventory_value)
        foreign_report_status, foreign_report = await request(app, "GET", f"/reports/inventory-value?branch_id={foreign_branch}", token)
        foreign_valuation_status, foreign_valuation = await request(app, "GET", f"/inventory/valuation?branch_id={foreign_branch}", token)
        assert foreign_report_status == foreign_valuation_status == 200
        assert foreign_report["total_items"] == foreign_report["total_value"] == 0
        assert foreign_valuation["total_value"] == 0
        exact_product = uuid4()
        async with sessions.begin() as db:
            db.add_all([Product(id=uuid4(), name=f"VTA02_MATCH nombre {index}", price=1, company_id=company)
                        for index in range(105)])
            db.add(Product(id=exact_product, name="Coincidencia por SKU exacto", sku="VTA02_MATCH",
                           price=10, company_id=company))
        code, product_matches = await request(app, "GET", "/products/?search=VTA02_MATCH&limit=100", token)
        assert code == 200 and product_matches[0]["id"] == str(exact_product), product_matches[:1]
        foreign_list = uuid4()
        async with sessions.begin() as db:
            db.add(PriceList(id=foreign_list, company_id=other, name="Lista ajena"))
            foreign_client = Client(company_id=other, name="Cliente ajeno")
            db.add(foreign_client)
            await db.flush()
            foreign_client_id = foreign_client.id
        code, client = await request(app, "POST", "/clients/", token, {"name": "Cliente local"})
        assert code == 200, client
        code, client_export = await request(app, "GET", "/clients/export?format=csv&q=Cliente%20local", token)
        assert code == 200 and b"Cliente local" in client_export["content"]
        assert b"Cliente ajeno" not in client_export["content"]
        code, empty_client_export = await request(app, "GET", "/clients/export?format=csv&q=SinCoincidenciasQA", token)
        assert code == 200 and b"Cliente local" not in empty_client_export["content"]
        local_price_list = uuid4()
        priced_variant_product, priced_variant_id = uuid4(), uuid4()
        async with sessions.begin() as db:
            db.add(PriceList(id=local_price_list, company_id=company, name="Lista Ventas QA", type="SALE"))
            db.add(PriceListItem(pricelist_id=local_price_list, product_id=product, price=7))
            db.add(Product(id=priced_variant_product, company_id=company, name="Producto variante precio", price=20))
            await db.flush()
            db.add(ProductVariant(id=priced_variant_id, product_id=priced_variant_product, company_id=company,
                                  name="Azul", price_extra=5))
            db.add(PriceListItem(pricelist_id=local_price_list, product_id=priced_variant_product,
                                 variant_id=priced_variant_id, price=9))
        code, _ = await request(app, "PUT", f"/clients/{client['id']}", token,
                                {"price_list_id": str(local_price_list)})
        assert code == 200
        code, preview = await request(app, "POST", "/sales/price-preview", token, {
            "client_id": client["id"], "items": [{"product_id": str(product), "quantity": 1, "price": 999}]
        })
        assert code == 200 and preview["price_list_id"] == str(local_price_list) and preview["items"][0]["price"] == 7, preview
        code, variant_preview = await request(app, "POST", "/sales/price-preview", token, {
            "client_id": client["id"], "items": [{"product_id": str(priced_variant_product),
                "variant_id": str(priced_variant_id), "quantity": 1, "price": 999}]
        })
        assert code == 200 and variant_preview["items"][0]["price"] == 9, variant_preview
        async with sessions.begin() as db:
            (await db.get(PriceList, local_price_list)).active = False
        code, inactive_preview = await request(app, "POST", "/sales/price-preview", token, {
            "client_id": client["id"], "items": [{"product_id": str(product), "quantity": 1, "price": 999}]
        })
        assert code == 400 and "no está activa" in inactive_preview["detail"], inactive_preview
        async with sessions.begin() as db:
            (await db.get(PriceList, local_price_list)).active = True
        code, discounted_below_list = await request(app, "POST", "/sales/", token, {
            "branch_id": str(branch), "client_id": client["id"],
            "items": [{"product_id": str(product), "quantity": 1, "price": 10, "discount": 8}],
        })
        assert code == 400 and "descuento" in discounted_below_list["detail"].lower(), discounted_below_list
        code, _ = await request(app, "POST", "/clients/", token,
                                {"name": "Lista ajena", "price_list_id": str(foreign_list)})
        assert code == 404
        code, _ = await request(app, "PUT", f"/clients/{client['id']}", token,
                                {"price_list_id": str(foreign_list)})
        assert code == 404
        code, _ = await request(app, "POST", "/opportunities/", token,
                                {"name": "Oportunidad ajena", "client_id": str(foreign_client_id)})
        assert code == 404
        code, opportunity = await request(app, "POST", "/opportunities/", token,
                                          {"name": "Venta potencial", "client_id": client["id"]})
        assert code == 200 and opportunity["client_name"] == "Cliente local", opportunity
        code, _ = await request(app, "PUT", f"/opportunities/{opportunity['id']}", token, {"stage": "LOST"})
        assert code == 400
        code, updated = await request(app, "PUT", f"/opportunities/{opportunity['id']}", token, {"stage": "WON"})
        assert code == 200 and updated["probability"] == 100, updated
        status, steps = await request(app, "GET", "/dashboard/onboarding", token)
        assert status == 200 and any(s["id"] == "first_sale" and not s["done"] for s in steps)
        body = {"branch_id": str(branch), "client_id": client["id"],
                "items": [{"product_id": str(product), "quantity": 2, "price": 10}]}
        create_key = str(uuid4())
        status, sale = await request(app, "POST", "/sales/", token, body, idempotency_key=create_key)
        assert status == 200, sale
        assert sale["total"] == 14 and sale["status"] == "DRAFT", sale
        assert sale["items"][0]["price"] == 7, sale["items"]
        search_client_status, search_client_sales = await request(app, "GET", "/sales/?search=Cliente%20local", token)
        search_reference_status, search_reference_sales = await request(app, "GET", f"/sales/?search={sale['id'][:8]}", token)
        search_foreign_status, search_foreign_sales = await request(app, "GET", "/sales/?search=Cliente%20ajeno", token)
        assert search_client_status == search_reference_status == search_foreign_status == 200
        assert [row["id"] for row in search_client_sales] == [sale["id"]]
        assert [row["id"] for row in search_reference_sales] == [sale["id"]]
        assert search_foreign_sales == []
        code, _ = await request(app, "GET", f"/sales/{sale['id']}/pdf/invoice", token)
        assert code == 400, "Un borrador no debe presentarse como factura"
        code, _ = await request(app, "GET", f"/sales/{sale['id']}/pdf/quote", token)
        assert code == 400, "El PDF de cotización solo corresponde a estado QUOTE"
        replay_status, replayed_sale = await request(app, "POST", "/sales/", token, body, idempotency_key=create_key)
        assert replay_status == 200 and replayed_sale["id"] == sale["id"], replayed_sale
        conflict_status, key_conflict = await request(app, "POST", "/sales/", token,
            {**body, "items": [{"product_id": str(product), "quantity": 3, "price": 10}]}, idempotency_key=create_key)
        assert conflict_status == 409, key_conflict
        code, stock = await request(app, "GET", f"/sales/availability?branch_id={branch}&product_id={product}", token)
        assert code == 200 and stock[0]["track_inventory"] and stock[0]["available_quantity"] == 10, stock
        foreign_token = create_access_token({"sub": "foreign-editor@example.com", "auth_version": 0})
        code, foreign_edit = await request(app, "PUT", f"/sales/{sale['id']}", foreign_token, body)
        assert code == 404, foreign_edit
        edit_body = {**body, "expected_updated_at": sale["updated_at"],
                     "notes": "Edición de precio manual contrastada con lista del cliente",
                     "items": [{"product_id": str(product), "quantity": 2, "price": 12}]}
        status, edited = await request(app, "PUT", f"/sales/{sale['id']}", token, edit_body)
        assert status == 200 and edited["total"] == 14 and edited["items"][0]["price"] == 7, edited
        status, conflict = await request(app, "PUT", f"/sales/{sale['id']}", token, edit_body)
        assert status == 409, conflict
        sale = edited
        status, steps = await request(app, "GET", "/dashboard/onboarding", token)
        assert status == 200 and any(s["id"] == "first_sale" and not s["done"] for s in steps)
        confirmations = await asyncio.gather(*(
            request(app, "PUT", f"/sales/{sale['id']}/status?status=CONFIRMED", token)
            for _ in range(2)
        ))
        assert all(status == 200 and result["status"] == "CONFIRMED" for status, result in confirmations)
        code, stock_after_reservation = await request(
            app, "GET", f"/sales/availability?branch_id={branch}&product_id={product}", token)
        assert code == 200 and stock_after_reservation[0]["available_quantity"] == 8, stock_after_reservation
        status, locked_edit = await request(app, "PUT", f"/sales/{sale['id']}", token,
                                            {**body, "expected_updated_at": None})
        assert status == 409, locked_edit
        async with sessions() as db:
            assert await db.scalar(select(Inventory.reserved_quantity).where(Inventory.product_id == product)) == 2
            assert await db.scalar(select(func.count()).select_from(InventoryMovement).where(
                InventoryMovement.type == MovementType.RESERVE)) == 1
        sale_id, item_id = sale["id"], sale["items"][0]["id"]
        async def transition(status):
            code, result = await request(app, "PUT", f"/sales/{sale_id}/status?status={status}", token)
            assert code == 200 and result["status"] == status, result
        await transition("PICKING")
        code, _ = await request(app, "POST", "/logistics/picking/update-item", token,
                                {"sale_item_id": item_id, "quantity_picked": 2})
        assert code == 200
        await transition("PACKING")
        code, result = await request(app, "POST", "/logistics/packages", token, {
            "sale_id": sale_id, "items": [{"sale_item_id": item_id, "quantity": 2}]
        })
        assert code == 200, result
        await transition("DISPATCHED")
        for action, expected, payload in (("deliver", "DELIVERED", {}), ("complete", "COMPLETED", None)):
            code, result = await request(app, "POST", f"/sales/{sale_id}/{action}", token, payload)
            assert code == 200 and result["status"] == expected, result
        code, steps = await request(app, "GET", "/dashboard/onboarding", token)
        assert code == 200 and any(s["id"] == "first_sale" and s["done"] for s in steps)
        for invalid in (
            {**body, "branch_id": str(foreign_branch)},
            {**body, "items": [{"product_id": str(foreign_product), "quantity": 1, "price": 20}]},
        ):
            status, _ = await request(app, "POST", "/sales/", token, invalid)
            assert status == 404
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Sale)) == 1
            stock = (await db.execute(select(Inventory.quantity, Inventory.reserved_quantity)
                                      .where(Inventory.product_id == product))).one()
            assert tuple(stock) == (8, 0)
        code, priced_sale = await request(app, "POST", "/sales/", token, {
            "branch_id": str(branch), "client_id": client["id"], "status": "QUOTE",
            "items": [{"product_id": str(product), "quantity": 1, "price": 999},
                      {"product_id": str(priced_variant_product), "variant_id": str(priced_variant_id),
                       "quantity": 1, "price": 999}],
        })
        assert code == 200 and [item["price"] for item in priced_sale["items"]] == [7, 9], priced_sale
        code, edited_priced_sale = await request(app, "PUT", f"/sales/{priced_sale['id']}", token, {
            "branch_id": str(branch), "client_id": client["id"],
            "expected_updated_at": priced_sale["updated_at"],
            "items": [{"product_id": str(product), "quantity": 1, "price": 999},
                      {"product_id": str(priced_variant_product), "variant_id": str(priced_variant_id),
                       "quantity": 1, "price": 999}],
        })
        assert code == 200 and [item["price"] for item in edited_priced_sale["items"]] == [7, 9], edited_priced_sale
        code, reopened_priced_sale = await request(app, "GET", f"/sales/{priced_sale['id']}", token)
        assert code == 200 and [item["price"] for item in reopened_priced_sale["items"]] == [7, 9], reopened_priced_sale
        code, priced_quote_pdf = await request(app, "GET", f"/sales/{priced_sale['id']}/pdf/quote", token)
        assert code == 200 and priced_quote_pdf["content"].startswith(b"%PDF"), priced_quote_pdf
        if capture_path := os.getenv("LUMEFY_E1_PDF_CAPTURE"):
            Path(capture_path).parent.mkdir(parents=True, exist_ok=True)
            Path(capture_path).write_bytes(priced_quote_pdf["content"])
        code, session = await request(app, "POST", "/pos/sessions/open", token,
                                      {"branch_id": str(branch), "opening_amount": 100})
        assert code == 200, session
        checkout = {"idempotency_key": str(uuid4()), "branch_id": str(branch),
                    "items": [{"product_id": str(product), "quantity": 1, "price": 40}],
                    "payment_method": "CASH", "amount_paid": 40}
        results = await asyncio.gather(*(request(app, "POST", "/pos/checkout", token, checkout) for _ in range(2)))
        assert all(code == 200 for code, _ in results), results
        assert results[0][1] == results[1][1]
        code, closed = await request(app, "POST", f"/pos/sessions/{session['id']}/close", token,
                                     {"counted_amount": 140})
        assert code == 200 and closed["expected_amount"] == 140 and closed["over_short"] == 0, closed
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Sale)) == 3
            assert await db.scalar(select(Inventory.quantity).where(Inventory.product_id == product)) == 7
        store_id, published_id, foreign_store, foreign_published = (uuid4() for _ in range(4))
        async with sessions.begin() as db:
            ecommerce_id = await db.scalar(select(AppDefinition.id).where(AppDefinition.slug == "ecommerce"))
            db.add(CompanyAppInstall(company_id=company, app_id=ecommerce_id, is_enabled=True))
            db.add(Storefront(id=store_id, company_id=company, name="Tienda", slug="demo",
                              is_enabled=True, currency="COP", fulfillment_warehouse_id=warehouse))
            db.add(Storefront(id=foreign_store, company_id=other, name="Otra tienda", slug="otra",
                              is_enabled=False, currency="COP"))
            db.add(PublishedProduct(id=published_id, storefront_id=store_id, product_id=product, slug="producto"))
            db.add(PublishedProduct(id=foreign_published, storefront_id=foreign_store,
                                    product_id=foreign_product, slug="ajeno"))
            db.add(StorePaymentGateway(storefront_id=store_id, provider="cod", display_name="Contraentrega",
                                       is_enabled=True, is_sandbox=True))
        shipping_import = ("destinations.csv", b"state_name,state_code,city_name,city_code\nAntioquia,05,Medellin,05001\n")
        import_path = f"/storefront/shipping/destinations/import?storefront_id={store_id}"
        code, imported = await request(app, "POST", import_path, token, multipart=shipping_import)
        assert code == 200 and imported["created"] == 1, imported
        code, repeated = await request(app, "POST", import_path, token, multipart=shipping_import)
        assert code == 200 and repeated["updated"] == 1 and repeated["created"] == 0, repeated
        code, _ = await request(app, "POST", f"/storefront/shipping/destinations/import?storefront_id={foreign_store}",
                                token, multipart=shipping_import)
        assert code == 404
        code, _ = await request(app, "POST", import_path, token, multipart=("invalid.csv", b"name\nX\n"))
        assert code == 422
        order = {"items": [{"published_product_id": str(published_id), "quantity": 1}],
                 "customer": {"full_name": "Cliente Prueba", "email": "buyer@example.com"},
                 "address": {"line1": "Calle 1"}, "payment_provider": "cod",
                 "idempotency_key": str(uuid4())}
        code, created = await request(app, "POST", f"/storefront/public/{store_id}/checkout/orders", "", order)
        assert code == 200, created
        cod_checkout = created
        receipt_path = f"/storefront/public/{store_id}/checkout/purchase-receipt"
        receipt_token = cod_checkout["purchase_tracking_token"]
        code, receipt = await request(app, "POST", receipt_path, "", {"token": receipt_token})
        assert code == 200 and receipt["order_id"] == cod_checkout["order_id"] and receipt["status"] == "pending"
        code, _ = await request(app, "POST", f"/storefront/public/{foreign_store}/checkout/purchase-receipt",
                                "", {"token": receipt_token})
        assert code == 403
        code, _ = await request(app, "POST", receipt_path, "", {"token": "invalid"})
        assert code == 403
        code, replay = await request(app, "POST", f"/storefront/public/{store_id}/checkout/orders", "", order)
        assert code == 200 and replay["order_id"] == created["order_id"], replay
        detail_sale_id = uuid.UUID(cod_checkout["order_id"])
        detail_extra_item_id = uuid4()
        detail_original_totals = None
        customer_account = StorefrontCustomerAccount(
            id=uuid4(), storefront_id=store_id, email="buyer@example.com", full_name="Cliente Prueba",
            hashed_password=get_password_hash("synthetic-test-password"),
        )
        async with sessions.begin() as db:
            detail_store = await db.get(Storefront, store_id)
            detail_sale = await db.get(Sale, detail_sale_id)
            detail_original_totals = (detail_sale.subtotal, detail_sale.total)
            db.add(customer_account)
            db.add(SaleItem(id=detail_extra_item_id, sale_id=detail_sale_id, product_id=product,
                            quantity=1, quantity_picked=0, price=25, discount=0, total=25))
            detail_sale.subtotal = float(detail_sale.subtotal or 0) + 25
            detail_sale.total = float(detail_sale.total or 0) + 25
            db.add_all([
                SalePackage(sale_id=detail_sale_id, carrier="Transportista QA", service_level="Estándar",
                            tracking_number="GUIA-QA-001", weight=1),
                SalePackage(sale_id=detail_sale_id, carrier="Transportista QA", service_level="Prioritario",
                            tracking_number=None, weight=1),
            ])
        customer_token = _create_storefront_access_token(customer_account, detail_store)
        account_order_detail_path = f"/storefront/public/{store_id}/account/orders/{detail_sale_id}"
        code, account_order_detail = await request(app, "GET", account_order_detail_path, customer_token)
        assert code == 200 and len(account_order_detail["lines"]) == 2, account_order_detail
        assert account_order_detail["packages"][0]["tracking_number"] == "GUIA-QA-001"
        assert account_order_detail["packages"][1]["tracking_number"] is None
        code, unauthorized_detail = await request(app, "GET",
            f"/storefront/public/{store_id}/account/orders/{uuid4()}", customer_token)
        assert code == 404, unauthorized_detail
        async with sessions.begin() as db:
            detail_sale = await db.get(Sale, detail_sale_id)
            detail_sale.subtotal, detail_sale.total = detail_original_totals
            await db.execute(delete(SaleItem).where(SaleItem.id == detail_extra_item_id))
        code, _ = await request(app, "GET", f"/storefront/public/{foreign_store}", "")
        assert code == 404
        code, _ = await request(app, "POST", f"/storefront/public/{store_id}/checkout/orders", "", {
            **order, "idempotency_key": str(uuid4()),
            "items": [{"published_product_id": str(foreign_published), "quantity": 1}],
        })
        assert code == 400
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(Sale)) == 4
            assert await db.scalar(select(Inventory.reserved_quantity).where(Inventory.product_id == product)) == 1
        quote_body = {
            "branch_id": str(branch), "status": "QUOTE",
            "valid_until": (datetime.now(timezone.utc) + timedelta(days=7)).isoformat(),
            "items": [{"product_id": str(product), "quantity": 1, "price": 10}],
        }
        code, quote = await request(app, "POST", "/sales/", token, quote_body)
        assert code == 200 and quote["status"] == "QUOTE", quote
        code, quote_pdf = await request(app, "GET", f"/sales/{quote['id']}/pdf/quote", token)
        assert code == 200 and quote_pdf["content"].startswith(b"%PDF")
        assert b"Cotizacion_" in quote_pdf["headers"].get(b"content-disposition", b"")
        code, _ = await request(app, "GET", f"/sales/{quote['id']}/pdf/invoice", token)
        assert code == 400
        code, _ = await request(app, "GET", f"/sales/{quote['id']}/pdf/quote", foreign_token)
        assert code == 404
        finished = uuid4()
        async with sessions.begin() as db:
            db.add(Product(id=finished, name="Producto terminado", price=30, company_id=company))
        code, bom = await request(app, "POST", "/manufacturing/boms", token, {
            "product_id": str(finished), "quantity": 1,
            "lines": [{"component_id": str(product), "quantity": 2}],
        })
        assert code == 200, bom
        code, _ = await request(app, "POST", "/manufacturing/orders", token, {
            "bom_id": bom["id"], "branch_id": str(foreign_branch), "quantity": 2,
        })
        assert code == 404
        code, manufacturing = await request(app, "POST", "/manufacturing/orders", token, {
            "bom_id": bom["id"], "branch_id": str(branch), "quantity": 2,
        })
        assert code == 200, manufacturing
        for action, expected in (("confirm", "CONFIRMED"), ("complete", "DONE")):
            code, result = await request(app, "POST", f"/manufacturing/orders/{manufacturing['id']}/{action}", token)
            assert code == 200 and result["status"] == expected, result
        async with sessions() as db:
            stock = (await db.execute(select(Inventory.product_id, Inventory.quantity, Inventory.reserved_quantity)
                                      .where(Inventory.company_id == company))).all()
            assert {row.product_id: (row.quantity, row.reserved_quantity) for row in stock} == {
                product: (3, 1), finished: (2, 0), zero_cost_product: (3, 0)
            }
        async with sessions.begin() as db:
            foreign_user = User(id=uuid4(), email="foreign@example.com", hashed_password="unused", company_id=other)
            db.add(foreign_user)
            db.add(Sale(company_id=other, branch_id=foreign_branch, user_id=foreign_user.id,
                        status=SaleStatus.CONFIRMED, total=9999))
        code, summary = await request(app, "GET", "/reports/sales-summary", token)
        assert code == 200, summary
        initial_count = sum(row["count"] for row in summary)
        initial_total = sum(row["total"] for row in summary)
        for expired in (True, False):
            until = datetime.now(timezone.utc) + timedelta(days=-1 if expired else 1)
            code, quote = await request(app, "POST", "/sales/", token, {
                "branch_id": str(branch), "status": "QUOTE", "valid_until": until.isoformat(),
                "client_id": client["id"], "items": [{"product_id": str(product), "quantity": 1, "price": 10}],
            })
            assert code == 200, quote
            code, result = await request(app, "PUT", f"/sales/{quote['id']}/status?status=CONFIRMED", token)
            assert code == (409 if expired else 200), result
            if not expired:
                repeated_code, repeated = await request(
                    app, "PUT", f"/sales/{quote['id']}/status?status=CONFIRMED", token)
                assert repeated_code == 200 and repeated["status"] == "CONFIRMED", repeated
            code, summary = await request(app, "GET", "/reports/sales-summary", token)
            assert code == 200, summary
            assert sum(row["count"] for row in summary) == initial_count + (0 if expired else 1)
            assert sum(row["total"] for row in summary) == initial_total + (0 if expired else 7)
        async with sessions() as db:
            assert await db.scalar(select(Inventory.reserved_quantity).where(Inventory.product_id == product)) == 2
        code, cancellable_quote = await request(app, "POST", "/sales/", token, {
            "branch_id": str(branch), "status": "QUOTE",
            "valid_until": (datetime.now(timezone.utc) + timedelta(days=2)).isoformat(),
            "items": [{"product_id": str(product), "quantity": 1, "price": 10}],
        })
        assert code == 200, cancellable_quote
        code, confirmed = await request(app, "PUT", f"/sales/{cancellable_quote['id']}/status?status=CONFIRMED", token)
        assert code == 200 and confirmed["status"] == "CONFIRMED", confirmed
        async with sessions() as db:
            assert await db.scalar(select(Inventory.reserved_quantity).where(Inventory.product_id == product)) == 3
        code, cancelled = await request(app, "PUT", f"/sales/{cancellable_quote['id']}/status?status=CANCELLED", token)
        assert code == 200 and cancelled["status"] == "CANCELLED", cancelled
        repeated_cancel_code, repeated_cancel = await request(
            app, "PUT", f"/sales/{cancellable_quote['id']}/status?status=CANCELLED", token)
        assert repeated_cancel_code == 200 and repeated_cancel["status"] == "CANCELLED", repeated_cancel
        async with sessions() as db:
            assert await db.scalar(select(Inventory.reserved_quantity).where(Inventory.product_id == product)) == 2
        async with sessions.begin() as db:
            db.add(User(email="platform@example.com", hashed_password=get_password_hash("test-password"),
                        is_superuser=True))
            db.add(Plan(code="PRO", name="Profesional", price=100, currency="USD"))
        code, _ = await request(app, "GET", "/admin/billing", token)
        assert code == 403
        code, platform_login = await request(app, "POST", "/login/access-token", "", {
            "username": "platform@example.com", "password": "test-password"
        }, form=True)
        assert code == 200, platform_login
        platform_token = platform_login["access_token"]
        now = datetime.now(timezone.utc)
        charge = {"idempotency_key": str(uuid4()), "plan_code": "PRO", "period_start": now.isoformat(),
                  "period_end": (now + timedelta(days=30)).isoformat(), "amount": 100, "reference": "QA-001"}
        code, record = await request(app, "POST", f"/admin/companies/{company}/billing", platform_token, charge)
        assert code == 201, record
        code, replay = await request(app, "POST", f"/admin/companies/{company}/billing", platform_token, charge)
        assert code == 201 and replay["id"] == record["id"], replay
        checks = await asyncio.gather(*(request(app, "POST", f"/admin/billing/{record['id']}/verify",
                                              platform_token, {"status": "PAID"}) for _ in range(2)))
        assert all(code == 200 and result["status"] == "PAID" for code, result in checks), checks
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(SaaSBillingRecord)) == 1
            renewed = await db.get(Company, company)
            assert renewed.plan == "PRO"
            assert datetime.fromisoformat(renewed.valid_until) == now + timedelta(days=30)
        onboarding = {"name": "Empresa nueva", "plan": "PRO", "admin_email": "new-admin@example.com",
                      "admin_password": "test-password", "admin_name": "Administradora"}
        code, created_company = await request(app, "POST", "/admin/companies", platform_token, onboarding)
        assert code == 200, created_company
        new_id = created_company["company"]["id"]
        code, matching = await request(app, "GET", "/admin/companies?search=Empresa%20nueva&limit=1", platform_token)
        assert code == 200 and len(matching) == 1 and matching[0]["id"] == new_id, matching
        code, company_detail = await request(app, "GET", f"/admin/companies/{new_id}", platform_token)
        assert code == 200 and company_detail["id"] == new_id, company_detail
        code, first_page = await request(app, "GET", "/admin/companies?skip=0&limit=1", platform_token)
        code2, second_page = await request(app, "GET", "/admin/companies?skip=1&limit=1", platform_token)
        assert code == code2 == 200 and len(first_page) == len(second_page) == 1
        assert first_page[0]["id"] != second_page[0]["id"]
        code, _ = await request(app, "GET", f"/admin/companies/{new_id}", token)
        assert code == 403
        code, _ = await request(app, "GET", f"/admin/companies/{uuid4()}", platform_token)
        assert code == 404
        code, _ = await request(app, "POST", "/admin/companies", platform_token, onboarding)
        assert code == 400
        code, new_login = await request(app, "POST", "/login/access-token", "", {
            "username": "new-admin@example.com", "password": "test-password"
        }, form=True)
        assert code == 200, new_login
        code, new_steps = await request(app, "GET", "/dashboard/onboarding", new_login["access_token"])
        assert code == 200 and any(step["id"] == "warehouse" and step["done"] for step in new_steps), new_steps
        code, _ = await request(app, "GET", "/admin/billing", new_login["access_token"])
        assert code == 403
        async with sessions() as db:
            from uuid import UUID
            tenant_id = UUID(new_id)
            assert await db.scalar(select(func.count()).select_from(Branch).where(Branch.company_id == tenant_id)) == 1
            assert await db.scalar(select(func.count()).select_from(Warehouse).where(Warehouse.company_id == tenant_id)) == 1
        variant_product, variant_id = uuid4(), uuid4()
        foreign_supplier = uuid4()
        async with sessions.begin() as db:
            db.add(Product(id=variant_product, company_id=company, name="Producto con variantes", price=20))
            db.add(ProductVariant(id=variant_id, product_id=variant_product, company_id=company, name="Rojo"))
            db.add(Supplier(id=foreign_supplier, company_id=other, name="Proveedor ajeno"))
        code, supplier = await request(app, "POST", "/suppliers/", token, {"name": "Proveedor local"})
        assert code == 200, supplier
        code, _ = await request(app, "POST", "/supplier-product-links/", token, {
            "supplier_id": supplier["id"], "product_id": str(variant_product), "variant_id": str(variant_id),
            "supplier_sku": "N-ROJO", "unit_cost": 10, "currency": "COP", "is_preferred": True,
        })
        assert code == 201
        purchase_body = {"branch_id": str(branch), "items": [
            {"product_id": str(variant_product), "variant_id": str(variant_id), "quantity": 3, "unit_cost": 10}
        ]}
        purchase_body["supplier_id"] = supplier["id"]
        code, _ = await request(app, "POST", "/purchases/", token,
                                {**purchase_body, "supplier_id": str(foreign_supplier)})
        assert code == 404
        code, _ = await request(app, "POST", "/purchases/", token, {
            **purchase_body, "items": [{**purchase_body["items"][0], "variant_id": str(uuid4())}]
        })
        assert code == 404
        code, purchase = await request(app, "POST", "/purchases/", token, purchase_body)
        assert code == 200 and purchase["items"][0]["variant_id"] == str(variant_id), purchase
        for status in ("VALIDATION", "CONFIRMED"):
            code, purchase = await request(app, "PUT", f"/purchases/{purchase['id']}/status?status={status}", token)
            assert code == 200 and purchase["status"] == status, purchase
        receipt = {"items": [{"item_id": purchase["items"][0]["id"], "qty_received": 1}]}
        receipt_key = str(uuid4())
        receipts = await asyncio.gather(*(request(app, "POST", f"/purchases/{purchase['id']}/receive", token, receipt,
                                                  idempotency_key=receipt_key)
                                          for _ in range(2)))
        assert all(code == 200 for code, _ in receipts), receipts
        assert all(result["items"][0]["received_qty"] == 1 for _, result in receipts)
        code, _ = await request(app, "POST", f"/purchases/{purchase['id']}/receive", token,
                                {"items": [{"item_id": purchase["items"][0]["id"], "qty_received": 2}]},
                                idempotency_key=receipt_key)
        assert code == 409
        code, received = await request(app, "POST", f"/purchases/{purchase['id']}/receive", token,
                                       {"items": [{"item_id": purchase["items"][0]["id"], "qty_received": 2}]},
                                       idempotency_key=str(uuid4()))
        assert code == 200 and received["status"] == "RECEIVED", received
        code, second_supplier = await request(app, "POST", "/suppliers/", token, {"name": "Proveedor alterno"})
        assert code == 200, second_supplier
        code, second_offer = await request(app, "POST", "/supplier-product-links/", token, {
            "supplier_id": second_supplier["id"], "product_id": str(variant_product), "variant_id": str(variant_id),
            "supplier_sku": "S-ROJO", "unit_cost": 12, "currency": "COP",
        })
        assert code == 201, second_offer
        second_purchase_body = {"supplier_id": second_supplier["id"], "branch_id": str(branch), "items": [
            {"product_id": str(variant_product), "variant_id": str(variant_id), "quantity": 2, "unit_cost": 12}
        ]}
        code, second_purchase = await request(app, "POST", "/purchases/", token, second_purchase_body)
        assert code == 200 and second_purchase["supplier_id"] == second_supplier["id"]
        for status in ("VALIDATION", "CONFIRMED"):
            code, second_purchase = await request(app, "PUT", f"/purchases/{second_purchase['id']}/status?status={status}", token)
            assert code == 200 and second_purchase["status"] == status
        code, second_received = await request(app, "POST", f"/purchases/{second_purchase['id']}/receive", token, {
            "items": [{"item_id": second_purchase["items"][0]["id"], "qty_received": 2}]
        })
        assert code == 200 and second_received["status"] == "RECEIVED", second_received
        return_payload = {"reason": "Empaque dañado", "items": [
            {"item_id": purchase["items"][0]["id"], "qty_returned": 1}
        ]}
        return_key = str(uuid4())
        code, returned = await request(app, "POST", f"/purchases/{purchase['id']}/return", token,
                                       return_payload, idempotency_key=return_key)
        assert code == 200 and returned["items"][0]["returned_qty"] == 1, returned
        async with sessions() as db:
            supplier_balance = await db.scalar(select(Supplier.current_balance).where(Supplier.id == uuid.UUID(supplier["id"])))
            credit = await db.scalar(select(AccountLedger).where(
                AccountLedger.partner_id == uuid.UUID(supplier["id"]),
                AccountLedger.partner_type == PartnerType.SUPPLIER,
                AccountLedger.type == LedgerType.REFUND,
                AccountLedger.reference_id == purchase["id"],
            ))
            assert supplier_balance == -10 and credit and credit.amount == 10
        code, duplicate_return = await request(app, "POST", f"/purchases/{purchase['id']}/return", token,
                                               return_payload, idempotency_key=return_key)
        assert code == 200 and duplicate_return["items"][0]["returned_qty"] == 1, duplicate_return
        code, excess_return = await request(app, "POST", f"/purchases/{purchase['id']}/return", token, {
            "reason": "Intento excedido", "items": [
                {"item_id": purchase["items"][0]["id"], "qty_returned": 3}
            ]
        }, idempotency_key=str(uuid4()))
        assert code == 400, excess_return
        code, source_matches = await request(app, "GET", "/purchases/?status=RECEIVED&search=Proveedor%20local", token)
        assert code == 200 and [item["id"] for item in source_matches] == [purchase["id"]], source_matches
        code, ineligible_sources = await request(app, "GET", "/purchases/?status=CONFIRMED", token)
        assert code == 200 and all(item["status"] == "CONFIRMED" for item in ineligible_sources), ineligible_sources
        code, _ = await request(app, "GET", "/purchases/?status=NOT_A_STATUS", token)
        assert code == 400
        code, export = await request(app, "GET", "/purchases/export?format=csv&status=RECEIVED&search=Proveedor%20local", token)
        assert code == 200 and b"Proveedor local" in export["content"]
        code, empty_export = await request(app, "GET", "/purchases/export?format=csv&search=SinCoincidenciasQA", token)
        assert code == 200 and b"Proveedor local" not in empty_export["content"]
        code, _ = await request(app, "GET", "/purchases/export?format=csv&status=NOT_A_STATUS", token)
        assert code == 400
        async with sessions() as db:
            assert await db.scalar(select(Inventory.quantity).where(Inventory.variant_id == variant_id,
                                                                    Inventory.warehouse_id == warehouse)) == 4
        for tracking in ("LOT", "SERIAL"):
            tracked_product = uuid4()
            async with sessions.begin() as db:
                db.add(Product(id=tracked_product, company_id=company, name=f"Producto QA {tracking}",
                               tracking_type=tracking, price=20))
            code, tracked = await request(app, "POST", "/purchases/", token, {
                "supplier_id": supplier["id"], "branch_id": str(branch),
                "items": [{"product_id": str(tracked_product), "quantity": 2, "unit_cost": 10}]
            })
            assert code == 200, tracked
            for status in ("VALIDATION", "CONFIRMED"):
                code, tracked = await request(app, "PUT", f"/purchases/{tracked['id']}/status?status={status}", token)
                assert code == 200, tracked
            detail = {"lot_number": "LOTE-QA"} if tracking == "LOT" else {"serial_numbers": ["SER-1", "SER-2"]}
            code, tracked = await request(app, "POST", f"/purchases/{tracked['id']}/receive", token, {
                "items": [{"item_id": tracked["items"][0]["id"], "qty_received": 2, **detail}]
            })
            assert code == 200, tracked
            async with sessions.begin() as db:
                stock = await db.scalar(select(Inventory).where(Inventory.product_id == tracked_product,
                    Inventory.warehouse_id == warehouse, Inventory.company_id == company))
                stock.reserved_quantity = 2
            returned_detail = {"lot_number": "LOTE-QA"} if tracking == "LOT" else {"serial_numbers": ["SER-1"]}
            body = {"reason": "Devolución de prueba", "items": [
                {"item_id": tracked["items"][0]["id"], "qty_returned": 1, **returned_detail}]}
            code, _ = await request(app, "POST", f"/purchases/{tracked['id']}/return", token, body,
                                    idempotency_key=str(uuid4()))
            assert code == 409
            async with sessions.begin() as db:
                stock = await db.scalar(select(Inventory).where(Inventory.product_id == tracked_product,
                    Inventory.warehouse_id == warehouse, Inventory.company_id == company))
                stock.reserved_quantity = 0
            code, result = await request(app, "POST", f"/purchases/{tracked['id']}/return", token, body,
                                         idempotency_key=str(uuid4()))
            assert code == 200 and result["items"][0]["returned_qty"] == 1, result
            async with sessions() as db:
                remaining = await db.scalar(select(func.sum(InventoryLot.quantity)).where(
                    InventoryLot.product_id == tracked_product, InventoryLot.company_id == company))
                assert remaining == 1
        return_body = {"sale_id": sale_id, "reason": "Producto defectuoso",
                       "items": [{"sale_item_id": item_id, "quantity": 1}]}
        return_key = str(uuid4())
        returns = await asyncio.gather(*(request(app, "POST", "/returns", token, return_body,
                                                idempotency_key=return_key) for _ in range(2)))
        assert all(code == 200 for code, _ in returns), returns
        assert returns[0][1]["id"] == returns[1][1]["id"]
        code, _ = await request(app, "POST", "/returns", token, {**return_body, "reason": "Otro motivo"},
                                idempotency_key=return_key)
        assert code == 409
        return_id = returns[0][1]["id"]
        code, matched_returns = await request(app, "GET", "/returns?search=defectuoso&skip=0&limit=1", token)
        assert code == 200 and [r["id"] for r in matched_returns] == [return_id], matched_returns
        code, accent_returns = await request(app, "GET", "/returns?search=def%C3%A9ctuoso&limit=1", token)
        assert code == 200 and [r["id"] for r in accent_returns] == [return_id], accent_returns
        code, empty_returns = await request(app, "GET", "/returns?search=sin-coincidencia&limit=1", token)
        assert code == 200 and empty_returns == []
        approvals = await asyncio.gather(*(request(app, "POST", f"/returns/{return_id}/approve", token)
                                          for _ in range(2)))
        assert sorted(code for code, _ in approvals) == [200, 400], approvals
        async with sessions() as db:
            assert await db.scalar(select(func.count()).select_from(ReturnOrder)) == 1
            assert await db.scalar(select(Inventory.quantity).where(Inventory.product_id == product,
                                                                   Inventory.warehouse_id == warehouse)) == 4
            assert await db.scalar(select(func.count()).select_from(InventoryMovement).where(
                InventoryMovement.reference_id == return_id, InventoryMovement.type == MovementType.IN
            )) == 1
        second_warehouse, foreign_warehouse = uuid4(), uuid4()
        async with sessions.begin() as db:
            db.add_all([
                Warehouse(id=second_warehouse, name="Bodega secundaria", code="S", branch_id=branch, company_id=company),
                Warehouse(id=foreign_warehouse, name="Bodega ajena", code="F", branch_id=foreign_branch, company_id=other),
                Inventory(product_id=product, branch_id=branch, warehouse_id=second_warehouse, company_id=company, quantity=50),
            ])
        # Multiple warehouses require an explicit scope for manufacturing.
        code, _ = await request(app, "POST", "/manufacturing/orders", token, {
            "bom_id": bom["id"], "branch_id": str(branch), "warehouse_id": str(foreign_warehouse), "quantity": 1
        })
        assert code == 404
        code, scoped = await request(app, "POST", "/manufacturing/orders", token, {
            "bom_id": bom["id"], "branch_id": str(branch), "warehouse_id": str(second_warehouse), "quantity": 1
        })
        assert code == 200 and scoped["warehouse_id"] == str(second_warehouse), scoped
        for action in ("confirm", "complete"):
            code, result = await request(app, "POST", f"/manufacturing/orders/{scoped['id']}/{action}", token)
            assert code == 200, result
        async with sessions() as db:
            assert await db.scalar(select(Inventory.quantity).where(
                Inventory.product_id == product, Inventory.warehouse_id == second_warehouse)) == 48
            assert await db.scalar(select(Inventory.quantity).where(
                Inventory.product_id == finished, Inventory.warehouse_id == second_warehouse)) == 1
        # Restore the fixture quantity before the stock-take scenario.
        async with sessions.begin() as db:
            stock = await db.scalar(select(Inventory).where(
                Inventory.product_id == product, Inventory.warehouse_id == second_warehouse))
            stock.quantity = 50
        variant_product, variant_finished = uuid4(), uuid4()
        component_variant, finished_variant, other_variant = uuid4(), uuid4(), uuid4()
        async with sessions.begin() as db:
            db.add_all([
                Product(id=variant_product, name="Componente con variantes", price=10, company_id=company),
                Product(id=variant_finished, name="Terminado con variantes", price=20, company_id=company),
            ])
            await db.flush()
            db.add_all([
                ProductVariant(id=component_variant, product_id=variant_product, name="Componente rojo", company_id=company),
                ProductVariant(id=finished_variant, product_id=variant_finished, name="Terminado rojo", company_id=company),
                ProductVariant(id=other_variant, product_id=variant_product, name="Componente azul", company_id=company),
            ])
            await db.flush()
            db.add_all([
                Inventory(product_id=variant_product, variant_id=component_variant, branch_id=branch,
                          warehouse_id=second_warehouse, company_id=company, quantity=10, average_cost=3),
                Inventory(product_id=variant_product, variant_id=other_variant, branch_id=branch,
                          warehouse_id=second_warehouse, company_id=company, quantity=20),
            ])
        code, _ = await request(app, "POST", "/manufacturing/boms", token, {
            "product_id": str(variant_finished), "variant_id": str(component_variant),
            "lines": [{"component_id": str(variant_product), "variant_id": str(component_variant), "quantity": 2}]
        })
        assert code == 400
        legacy_variant = uuid4()
        async with sessions.begin() as db:
            db.add(ProductVariant(id=legacy_variant, product_id=variant_product,
                                  name="Variante heredada", company_id=None))
        code, legacy_bom = await request(app, "POST", "/manufacturing/boms", token, {
            "product_id": str(variant_finished),
            "lines": [{"component_id": str(variant_product), "variant_id": str(legacy_variant), "quantity": 1}]
        })
        assert code == 200 and legacy_bom["lines"][0]["variant_id"] == str(legacy_variant), legacy_bom
        code, variant_bom = await request(app, "POST", "/manufacturing/boms", token, {
            "product_id": str(variant_finished), "variant_id": str(finished_variant),
            "lines": [{"component_id": str(variant_product), "variant_id": str(component_variant), "quantity": 2}]
        })
        assert code == 200 and variant_bom["lines"][0]["variant_id"] == str(component_variant), variant_bom
        async with sessions() as db:
            with pytest.raises(HTTPException) as protected:
                await _purge_catalog_dependencies(db, company_id=company, product_ids=[variant_product],
                                                  variant_ids=[component_variant, other_variant])
            assert protected.value.status_code == 409
        for product_id, variant_id in ((variant_product, component_variant), (variant_finished, finished_variant)):
            code, _ = await request(app, "DELETE", f"/products/{product_id}/variants/{variant_id}", token)
            assert code == 409
        code, variant_order = await request(app, "POST", "/manufacturing/orders", token, {
            "bom_id": variant_bom["id"], "branch_id": str(branch),
            "warehouse_id": str(second_warehouse), "quantity": 2
        })
        assert code == 200, variant_order
        code, result = await request(app, "POST", f"/manufacturing/orders/{variant_order['id']}/confirm", token)
        assert code == 200, result
        async with sessions() as db:
            with pytest.raises(HTTPException) as protected:
                await _purge_catalog_dependencies(db, company_id=company, product_ids=[variant_finished],
                                                  variant_ids=[finished_variant])
            assert protected.value.status_code == 409
        code, result = await request(app, "POST", f"/manufacturing/orders/{variant_order['id']}/complete", token)
        assert code == 200, result
        async with sessions() as db:
            quantities = dict((await db.execute(select(Inventory.variant_id, Inventory.quantity).where(
                Inventory.warehouse_id == second_warehouse,
                Inventory.variant_id.in_([component_variant, finished_variant, other_variant])))).all())
            assert quantities == {component_variant: 6, finished_variant: 2, other_variant: 20}
            movements = (await db.execute(select(InventoryMovement.variant_id, InventoryMovement.quantity).where(
                InventoryMovement.reference_id == variant_order["id"]))).all()
            assert dict(movements) == {component_variant: -4, finished_variant: 2}
        new_finished_variant = uuid4()
        async with sessions.begin() as db:
            db.add(ProductVariant(id=new_finished_variant, product_id=variant_finished,
                                  name="Terminado compartido", company_id=company))
        concurrent_orders = []
        for component in (component_variant, other_variant):
            code, shared_bom = await request(app, "POST", "/manufacturing/boms", token, {
                "product_id": str(variant_finished), "variant_id": str(new_finished_variant),
                "lines": [{"component_id": str(variant_product), "variant_id": str(component), "quantity": 1}]
            })
            assert code == 200, shared_bom
            code, shared_order = await request(app, "POST", "/manufacturing/orders", token, {
                "bom_id": shared_bom["id"], "branch_id": str(branch),
                "warehouse_id": str(second_warehouse), "quantity": 1
            })
            assert code == 200, shared_order
            code, result = await request(app, "POST", f"/manufacturing/orders/{shared_order['id']}/confirm", token)
            assert code == 200, result
            concurrent_orders.append(shared_order["id"])
        completed = await asyncio.gather(*(request(app, "POST", f"/manufacturing/orders/{order_id}/complete", token)
                                           for order_id in concurrent_orders))
        assert [code for code, _ in completed] == [200, 200], completed
        async with sessions() as db:
            assert await db.scalar(select(Inventory.quantity).where(
                Inventory.warehouse_id == second_warehouse, Inventory.variant_id == new_finished_variant)) == 2
            assert await db.scalar(select(func.count()).select_from(Inventory).where(
                Inventory.warehouse_id == second_warehouse, Inventory.variant_id == new_finished_variant)) == 1
        async with sessions.begin() as db:
            for stock in (await db.scalars(select(Inventory).where(
                Inventory.warehouse_id == second_warehouse,
                Inventory.variant_id.in_([component_variant, finished_variant, other_variant, new_finished_variant])))).all():
                await db.delete(stock)
        snapshot_product = uuid4()
        async with sessions.begin() as db:
            db.add(Product(id=snapshot_product, name="Producto de sincronización", price=1, company_id=company))
            await db.flush()
            db.add(Inventory(product_id=snapshot_product, branch_id=branch, warehouse_id=second_warehouse,
                             company_id=company, quantity=5, reserved_quantity=0))
        async with sessions() as reservation:
            stock = await reservation.scalar(select(Inventory).where(
                Inventory.product_id == snapshot_product).with_for_update())
            stock.reserved_quantity = 3
            await reservation.flush()
            async def sync_snapshot():
                async with sessions.begin() as db:
                    writer = InventorySnapshotWriter(db, company, branch, second_warehouse,
                                                     SimpleNamespace(inventory_updated=0))
                    return await writer.upsert(SimpleNamespace(id=snapshot_product), None, 2)
            pending = asyncio.create_task(sync_snapshot())
            await asyncio.sleep(0.1)
            assert not pending.done()
            await reservation.commit()
            assert not await pending
        async with sessions() as db:
            stock = await db.scalar(select(Inventory).where(Inventory.product_id == snapshot_product))
            assert (stock.quantity, stock.reserved_quantity) == (5, 3)
        code, _ = await request(app, "POST", "/stock-take/", token, {
            "branch_id": str(branch), "warehouse_id": str(foreign_warehouse)
        })
        assert code == 409
        code, take = await request(app, "POST", "/stock-take/", token, {
            "branch_id": str(branch), "warehouse_id": str(second_warehouse)
        })
        assert code == 200 and take["warehouse_id"] == str(second_warehouse), take
        item = next(item for item in take["items"] if item["product_id"] == str(product))
        assert item["system_qty"] == 50
        code, _ = await request(app, "PUT", f"/stock-take/{take['id']}/count", token, {
            "items": [{"id": item["id"], "counted_qty": 51}]
        })
        assert code == 200
        results = await asyncio.gather(*(request(app, "POST", f"/stock-take/{take['id']}/apply", token) for _ in range(2)))
        assert sorted(code for code, _ in results) == [200, 400], results
        async with sessions() as db:
            assert await db.scalar(select(Inventory.quantity).where(Inventory.product_id == product, Inventory.warehouse_id == warehouse)) == 4
            assert await db.scalar(select(Inventory.quantity).where(Inventory.product_id == product, Inventory.warehouse_id == second_warehouse)) == 51
            assert await db.scalar(select(func.count()).select_from(InventoryMovement).where(
                InventoryMovement.reference_id == take["id"], InventoryMovement.type == MovementType.ADJ
            )) == 1
        code, stale = await request(app, "POST", "/stock-take/", token, {
            "branch_id": str(branch), "warehouse_id": str(second_warehouse)
        })
        assert code == 200, stale
        item = next(item for item in stale["items"] if item["product_id"] == str(product))
        code, _ = await request(app, "PUT", f"/stock-take/{stale['id']}/count", token, {
            "items": [{"id": item["id"], "counted_qty": 53}]
        })
        assert code == 200
        async with sessions.begin() as db:
            inventory = await db.scalar(select(Inventory).where(Inventory.product_id == product, Inventory.warehouse_id == second_warehouse))
            inventory.quantity = 52
        code, _ = await request(app, "POST", f"/stock-take/{stale['id']}/apply", token)
        assert code == 409
        code, _ = await request(app, "POST", f"/stock-take/{stale['id']}/cancel", token)
        assert code == 200
        accounts = await asyncio.gather(*(request(app, "POST", "/accounting/accounts", token, {
            "code": "1101", "name": "Caja", "account_type": "ASSET"
        }) for _ in range(2)))
        assert sorted(code for code, _ in accounts) == [200, 409], accounts
        cash = next(body for code, body in accounts if code == 200)
        code, income = await request(app, "POST", "/accounting/accounts", token, {
            "code": "4101", "name": "Ingresos", "account_type": "INCOME"
        })
        assert code == 200, income
        foreign_account = uuid4()
        async with sessions.begin() as db:
            db.add(ChartAccount(id=foreign_account, code="1101", name="Caja ajena", account_type="ASSET", company_id=other))
        lines = [{"account_id": cash["id"], "debit": 0.3}, {"account_id": income["id"], "credit": 0.3}]
        code, _ = await request(app, "POST", "/accounting/journals", token, {"lines": [{**lines[0], "debit": float("nan")}, lines[1]]})
        assert code == 422
        code, _ = await request(app, "POST", "/accounting/journals", token, {"lines": [lines[0], {**lines[1], "credit": 0.2}]})
        assert code == 400
        code, _ = await request(app, "POST", "/accounting/journals", token, {"lines": [lines[0], {**lines[1], "account_id": str(foreign_account)}]})
        assert code == 404
        code, journal = await request(app, "POST", "/accounting/journals", token, {"lines": lines})
        assert code == 200 and len(journal["lines"]) == 2, journal
        code, journals = await request(app, "GET", "/accounting/journals", token)
        assert code == 200 and len(journals) == 1, journals
        code, balance = await request(app, "GET", "/accounting/trial-balance", token)
        assert code == 200 and len(balance) == 2, balance
        assert sum(row["balance"] for row in balance) == 0
        async with sessions.begin() as db:
            db.add(JournalEntry(company_id=company, status=JournalEntryStatus.DRAFT))
        code, balance = await request(app, "GET", "/accounting/trial-balance", token)
        assert code == 200 and sum(row["debit"] for row in balance) == 0.3
        limited_role = uuid4()
        async with sessions.begin() as db:
            db.add(Role(id=limited_role, name="Consulta", company_id=company, permissions={"view_products": True}))
            db.add(User(email="limited@example.com", hashed_password=get_password_hash("test-password"),
                        company_id=company, role_id=limited_role))
            db.add(Client(company_id=company, name="Secreto buscable", email="secret@example.com"))
            db.add(Product(company_id=other, name="Producto ajeno", price=1))
        code, limited_login = await request(app, "POST", "/login/access-token", "", {
            "username": "limited@example.com", "password": "test-password"
        }, form=True)
        assert code == 200
        limited_token = limited_login["access_token"]
        code, found = await request(app, "GET", "/search?q=Producto", limited_token)
        assert code == 200 and found["products"] and not any(
            item["title"] == "Producto ajeno" for item in found["products"]
        )
        assert not found["clients"] and not found["sales"] and not found["users"]
        code, found = await request(app, "GET", "/search?q=Secreto", limited_token)
        assert code == 200 and not any(found.values())
        code, found = await request(app, "GET", "/search?q=Secreto", token)
        assert code == 200 and found["clients"][0]["title"] == "Secreto buscable", found
        code, found = await request(app, "GET", "/search?q=%25%25", token)
        assert code == 200 and not any(found.values())
        code, purchase_request = await request(app, "POST", "/procurement/requests", token, {
            "branch_id": str(branch), "items": [{"product_id": str(product), "quantity": 2}]
        })
        assert code == 201, purchase_request
        request_id = purchase_request["id"]
        code, found_requests = await request(app, "GET", f"/procurement/requests?search={request_id}&limit=1", token)
        assert code == 200 and len(found_requests) == 1 and found_requests[0]["id"] == request_id
        assert found_requests[0]["items"][0]["product"]["id"] == str(product)
        code, empty_requests = await request(app, "GET", "/procurement/requests?search=%25%25", token)
        assert code == 200 and not empty_requests
        code, _ = await request(app, "GET", "/procurement/requests?status=INVALID", token)
        assert code == 400
        for status in ("SUBMITTED", "APPROVED"):
            code, _ = await request(app, "PUT", f"/procurement/requests/{request_id}/status", token, {"status": status})
            assert code == 200
        suppliers = [uuid4(), uuid4(), uuid4()]
        async with sessions.begin() as db:
            db.add_all(Supplier(id=id_, company_id=company, name=f"Proveedor {i}") for i, id_ in enumerate(suppliers))
        quote_ids = []
        for i, supplier_id in enumerate(suppliers):
            expiry = datetime.now(timezone.utc) + timedelta(days=-1 if i == 0 else 1)
            code, quote = await request(app, "POST", f"/procurement/requests/{request_id}/quotes", token, {
                "supplier_id": str(supplier_id), "valid_until": expiry.isoformat(),
                "items": [{"product_id": str(product), "quantity": 2, "unit_cost": 5}]
            })
            assert code == 201, quote
            quote_ids.append(quote["id"])
        code, _ = await request(app, "POST", f"/procurement/quotes/{quote_ids[0]}/accept", token)
        assert code == 409
        accepted = await asyncio.gather(*(request(app, "POST", f"/procurement/quotes/{id_}/accept", token)
                                           for id_ in quote_ids[1:]))
        assert sorted(code for code, _ in accepted) == [200, 409], accepted
        async with sessions() as db:
            purchase_id = next(body["purchase_id"] for code, body in accepted if code == 200)
            from uuid import UUID
            from app.models.purchase import PurchaseOrder
            assert await db.get(PurchaseOrder, UUID(purchase_id)) is not None
        code, _ = await request(app, "POST", "/warehouses/", token, {
            "branch_id": str(foreign_branch), "name": "Ajena", "code": "NO"
        })
        assert code == 404
        created = await asyncio.gather(*(request(app, "POST", "/warehouses/", token, {
            "branch_id": str(branch), "name": f"Bodega {i}", "code": f"NEW{i}", "is_default": True
        }) for i in range(2)))
        assert all(code == 200 for code, _ in created), created
        code, warehouses = await request(app, "GET", f"/warehouses/?branch_id={branch}", token)
        assert code == 200 and sum(item["is_default"] for item in warehouses) == 1
        default = next(item for item in warehouses if item["is_default"])
        code, _ = await request(app, "PUT", f"/warehouses/{default['id']}", token, {"is_default": False})
        assert code == 409
        code, _ = await request(app, "PUT", f"/warehouses/{default['id']}", token, {"code": "A"})
        assert code == 409
        async with sessions.begin() as db:
            db.add(Plan(code="FREE", name="Gratis", price=0, limits={"products": 10}, duration_days=30))
        registration = {"first_name": "Ana", "last_name": "Prueba", "email": "ana@example.com",
                        "password": "test-password", "company_name": "Comercio nuevo"}
        code, registered = await request(app, "POST", "/register", "", registration)
        assert code == 200, registered
        code, _ = await request(app, "POST", "/register", "", registration)
        assert code == 400
        new_token = registered["access_token"]
        code, steps = await request(app, "GET", "/dashboard/onboarding", new_token)
        assert code == 200 and all(step["done"] for step in steps if step["id"] in {"branch", "warehouse"})
        assert any(step["id"] == "product" and not step["done"] for step in steps)
        code, new_product = await request(app, "POST", "/products/", new_token, {
            "name": "Producto inicial", "sku": "INICIAL", "price": 12
        })
        assert code == 200, new_product
        code, branches = await request(app, "GET", "/warehouses/", new_token)
        assert code == 200 and len(branches) == 1
        new_branch = branches[0]["branch_id"]
        code, _ = await request(app, "POST", "/apps/install/ecommerce", new_token, {})
        assert code == 200
        code, store = await request(app, "POST", "/storefront/", new_token, {
            "name": "Comercio nuevo", "is_enabled": True, "fulfillment_warehouse_id": branches[0]["id"]
        })
        assert code == 200, store
        code, candidates = await request(app, "GET", f"/products/ecommerce-publishable?storefront_id={store['id']}&search=INICIAL&limit=26", new_token)
        assert code == 200 and len(candidates) == 1 and candidates[0]["id"] == new_product["id"]
        assert candidates[0]["is_published"] is False
        code, _ = await request(app, "GET", f"/products/ecommerce-publishable?storefront_id={store['id']}&limit=26", token)
        assert code == 404
        code, publication = await request(app, "POST", "/storefront/published-products", new_token, {
            "storefront_id": store["id"], "product_id": new_product["id"], "slug": "producto-inicial"
        })
        assert code == 200, publication
        code, steps = await request(app, "GET", "/dashboard/onboarding", new_token)
        assert code == 200 and any(step["id"] == "publication" and step["done"] for step in steps)
        code, new_supplier = await request(app, "POST", "/suppliers/", new_token, {"name": "Proveedor inicial"})
        assert code == 200, new_supplier
        code, purchase = await request(app, "POST", "/purchases/", new_token, {
            "branch_id": new_branch, "supplier_id": new_supplier["id"],
            "items": [{"product_id": new_product["id"], "quantity": 6, "unit_cost": 5}]
        })
        assert code == 200, purchase
        for status in ("VALIDATION", "CONFIRMED"):
            code, purchase = await request(app, "PUT", f"/purchases/{purchase['id']}/status?status={status}", new_token)
            assert code == 200, purchase
        code, _ = await request(app, "POST", f"/purchases/{purchase['id']}/receive", new_token, {
            "items": [{"item_id": purchase["items"][0]["id"], "qty_received": 6}]
        }, idempotency_key=str(uuid4()))
        assert code == 200
        catalog_queries: list[str] = []
        def record_catalog_query(_connection, _cursor, statement, _parameters, _context, _executemany):
            catalog_queries.append(statement)
        event.listen(engine.sync_engine, "before_cursor_execute", record_catalog_query)
        try:
            code, catalog = await request(app, "GET", f"/storefront/public/{store['id']}/products", "")
            full_catalog_query_count = len(catalog_queries)
            catalog_queries.clear()
            code, compact_catalog = await request(app, "GET",
                f"/storefront/public/{store['id']}/products?include_facets=false&page_size=1", "")
            compact_catalog_query_count = len(catalog_queries)
        finally:
            event.remove(engine.sync_engine, "before_cursor_execute", record_catalog_query)
        assert code == 200 and any(item["slug"] == "producto-inicial" for item in catalog["items"]), catalog
        assert code == 200 and compact_catalog["total_products"] == catalog["total_products"], compact_catalog
        assert compact_catalog["items"][0]["slug"] == "producto-inicial"
        assert compact_catalog["items"][0]["price"] == catalog["items"][0]["price"]
        assert compact_catalog_query_count < full_catalog_query_count, (
            f"continued catalog queries={compact_catalog_query_count}; "
            f"faceted catalog queries={full_catalog_query_count}"
        )
        code, filtered_catalog = await request(app, "GET",
            f"/storefront/public/{store['id']}/products?q=producto&include_facets=true", "")
        assert code == 200 and any(item["slug"] == "producto-inicial" for item in filtered_catalog["items"]), filtered_catalog
        code, empty_catalog = await request(app, "GET",
            f"/storefront/public/{store['id']}/products?q=sin-coincidencias&include_facets=true", "")
        assert code == 200 and empty_catalog["total_products"] == 0, empty_catalog

        code, _ = await request(app, "POST", "/storefront/payment-gateways", new_token, {
            "storefront_id": store["id"], "provider": "cod", "display_name": "Contraentrega",
            "is_enabled": True, "is_sandbox": True
        })
        assert code == 200
        checkout = {"items": [{"published_product_id": publication["id"], "quantity": 1}],
                    "customer": {"full_name": "Comprador de prueba", "email": "buyer@example.com"},
                    "address": {"line1": "Calle 1"}, "payment_provider": "cod", "idempotency_key": str(uuid4())}
        code, order = await request(app, "POST", f"/storefront/public/{store['id']}/checkout/orders", "", checkout)
        assert code == 200, order
        code, replay = await request(app, "POST", f"/storefront/public/{store['id']}/checkout/orders", "", checkout)
        assert code == 200 and replay["order_id"] == order["order_id"]
        code, first_sale = await request(app, "POST", "/sales/", new_token, {
            "branch_id": new_branch, "items": [{"product_id": new_product["id"], "quantity": 1, "price": 12}]
        })
        assert code == 200, first_sale
        created_instant = datetime.fromisoformat(first_sale["created_at"].replace("Z", "+00:00"))
        assert created_instant.tzinfo is not None, first_sale["created_at"]
        code, created_timeline = await request(app, "GET", f"/sales/{first_sale['id']}/timeline", new_token)
        assert code == 200, created_timeline
        created_event = next(event for event in created_timeline if event["event_type"] == "ORDER_CREATED")
        event_instant = datetime.fromisoformat(created_event["created_at"].replace("Z", "+00:00"))
        assert event_instant == created_instant, (first_sale["created_at"], created_event["created_at"])
        code, _ = await request(app, "PUT", f"/sales/{first_sale['id']}/status?status=CONFIRMED", new_token)
        assert code == 200
        code, pending_sales = await request(app, "GET",
            f"/sales/?actionable_only=true&branch_id={new_branch}", new_token)
        assert code == 200 and first_sale["id"] in {sale["id"] for sale in pending_sales}, pending_sales
        assert all(sale["branch_id"] == str(new_branch) for sale in pending_sales), pending_sales
        code, wrong_branch_sales = await request(app, "GET",
            f"/sales/?actionable_only=true&branch_id={uuid4()}", new_token)
        assert code == 200 and wrong_branch_sales == [], wrong_branch_sales
        sale_id = first_sale["id"]
        sale_item = first_sale["items"][0]["id"]
        code, _ = await request(app, "PUT", f"/sales/{sale_id}/status?status=PICKING", new_token)
        assert code == 200
        code, _ = await request(app, "POST", "/logistics/picking/update-item", new_token,
                                {"sale_item_id": sale_item, "quantity_picked": 1})
        assert code == 200
        code, _ = await request(app, "PUT", f"/sales/{sale_id}/status?status=PACKING", new_token)
        assert code == 200
        package_attempts = await asyncio.gather(*(
            request(app, "POST", "/logistics/packages", new_token, {
                "sale_id": sale_id, "items": [{"sale_item_id": sale_item, "quantity": 1}]
            })
            for _ in range(2)
        ))
        assert sorted(status for status, _ in package_attempts) == [200, 400], package_attempts
        code, _ = await request(app, "PUT", f"/sales/{sale_id}/status?status=DISPATCHED", new_token)
        assert code == 200
        code, _ = await request(app, "POST", f"/sales/{sale_id}/deliver", new_token, {})
        assert code == 200
        code, _ = await request(app, "POST", f"/sales/{first_sale['id']}/complete", new_token)
        assert code == 200
        code, pending_sales = await request(app, "GET", "/sales/?actionable_only=true", new_token)
        assert code == 200 and all(sale["id"] != first_sale["id"] for sale in pending_sales), pending_sales
        code, lifecycle_timeline = await request(app, "GET", f"/sales/{first_sale['id']}/timeline", new_token)
        assert code == 200, lifecycle_timeline
        lifecycle_instants = [datetime.fromisoformat(item["created_at"].replace("Z", "+00:00"))
                              for item in lifecycle_timeline]
        assert lifecycle_instants == sorted(lifecycle_instants), lifecycle_timeline
        lifecycle_statuses = [item["metadata"]["to"] for item in lifecycle_timeline
                               if item["event_type"] == "SALE_STATUS_CHANGED"]
        assert lifecycle_statuses.index("DELIVERED") < lifecycle_statuses.index("COMPLETED")
        code, steps = await request(app, "GET", "/dashboard/onboarding", new_token)
        assert code == 200 and all(step["done"] for step in steps if step["id"] in {"branch", "warehouse", "product", "price", "first_sale"})
        code, _ = await request(app, "POST", "/pricelists/", new_token, {
            "name": "Ajena", "items": [{"product_id": str(product), "price": 9}]
        })
        assert code == 400
        async with sessions.begin() as db:
            own_user = await db.scalar(select(User.id).where(User.email == "ana@example.com"))
            other_user = await db.scalar(select(User.id).where(User.email == "seller@example.com"))
            own_notice = Notification(user_id=own_user, title="Aviso propio", message="Prueba")
            other_notice = Notification(user_id=other_user, title="Aviso ajeno", message="Prueba")
            db.add_all([own_notice, other_notice])
            await db.flush()
            own_notice_id, other_notice_id = str(own_notice.id), str(other_notice.id)
        code, notices = await request(app, "GET", "/notifications/unread", new_token)
        assert code == 200 and any(item["id"] == own_notice_id for item in notices)
        assert not any(item["id"] == other_notice_id for item in notices)
        code, _ = await request(app, "PUT", f"/notifications/{other_notice_id}/read", new_token)
        assert code == 404
        code, _ = await request(app, "PUT", f"/notifications/{own_notice_id}/read", new_token)
        assert code == 200
        code, audit = await request(app, "GET", f"/audit/?user_id={other_user}", new_token)
        assert code == 200 and not audit
        code, _ = await request(app, "GET", "/notification-admin/templates", new_token)
        assert code == 403
        code, _ = await request(app, "GET", "/notification-admin/templates", platform_token)
        assert code == 200
        code, _ = await request(app, "GET", "/plans/", "")
        assert code == 200
        code, _ = await request(app, "GET", "/plans/all", new_token)
        assert code == 403
        code, _ = await request(app, "GET", "/system/health", new_token)
        assert code == 403
        code, company_info = await request(app, "GET", "/companies/me", new_token)
        assert code == 200 and company_info["id"] != str(company), company_info
        code, new_branches = await request(app, "GET", "/branches/", new_token)
        assert code == 200 and any(item["id"] == new_branch for item in new_branches)
        location = {"branch_id": new_branch, "name": "Zona de despacho", "code": "DESPACHO", "is_dispatch_location": True}
        results = await asyncio.gather(*(request(app, "POST", "/inventory-locations/", new_token, location) for _ in range(2)))
        assert sorted(code for code, _ in results) == [200, 409], results
        created_location = next(body for code, body in results if code == 200)
        assert created_location["warehouse_id"]
        code, _ = await request(app, "POST", "/inventory-locations/", token, location)
        assert code == 404
        code, locations = await request(app, "GET", "/inventory-locations/", token)
        assert code == 200 and not any(item["id"] == created_location["id"] for item in locations)
        code, _ = await request(app, "POST", "/inventory-locations/", new_token, {
            **location, "code": "AJENA", "warehouse_id": str(warehouse)
        })
        assert code == 404
        code, coupon = await request(app, "POST", "/coupons/", new_token, {
            "storefront_id": store["id"], "code": "BIENVENIDA", "value": 10
        })
        assert code == 200, coupon
        code, found_coupons = await request(app, "GET", f"/coupons/?storefront_id={store['id']}&search=BIENV&enabled=true&skip=0&limit=26", new_token)
        assert code == 200 and [item["id"] for item in found_coupons] == [coupon["id"]]
        code, no_coupons = await request(app, "GET", f"/coupons/?storefront_id={store['id']}&search=BIENV&enabled=false", new_token)
        assert code == 200 and no_coupons == []
        code, foreign_coupons = await request(app, "GET", f"/coupons/?storefront_id={store['id']}&search=BIENV", token)
        assert code == 200 and foreign_coupons == []
        code, _ = await request(app, "POST", "/coupons/", token, {
            "storefront_id": store["id"], "code": "AJENO", "value": 10
        })
        assert code in (403, 404)
        code, promotion = await request(app, "POST", "/promotions/", new_token, {
            "storefront_id": store["id"], "name": "Promoción inicial",
            "target_type": "ORDER", "discount_type": "PERCENT", "discount_value": 10
        })
        assert code == 200, promotion
        code, promotions = await request(app, "GET", f"/promotions/?storefront_id={store['id']}", new_token)
        assert code == 200 and any(item["id"] == promotion["id"] for item in promotions)
        code, filtered = await request(app, "GET", f"/promotions/?storefront_id={store['id']}&search=inicial&enabled=true&limit=26", new_token)
        assert code == 200 and [item["id"] for item in filtered] == [promotion["id"]]
        code, filtered = await request(app, "GET", f"/promotions/?storefront_id={store['id']}&enabled=false&limit=26", new_token)
        assert code == 200 and not any(item["id"] == promotion["id"] for item in filtered)
        code, foreign_promotions = await request(app, "GET", f"/promotions/?storefront_id={store['id']}&limit=26", token)
        assert code in (403, 404) or (code == 200 and foreign_promotions == [])
        code, collection = await request(app, "POST", "/storefront/collections", new_token, {
            "storefront_id": store["id"], "name": "Colección QA", "slug": "coleccion-qa"
        })
        assert code == 200, collection
        code, filtered = await request(app, "GET", f"/storefront/collections?storefront_id={store['id']}&search=coleccion-qa&limit=26", new_token)
        assert code == 200 and [item["id"] for item in filtered] == [collection["id"]]
        code, foreign_collections = await request(app, "GET", f"/storefront/collections?storefront_id={store['id']}&limit=26", token)
        assert code == 200 and foreign_collections == []
        code, invoice_client = await request(app, "POST", "/clients/", new_token, {"name": "Cliente de facturación"})
        assert code == 200, invoice_client
        invoice_sales = []
        for _ in range(2):
            code, sale = await request(app, "POST", "/sales/", new_token, {
                "branch_id": new_branch, "client_id": invoice_client["id"],
                "items": [{"product_id": new_product["id"], "quantity": 1, "price": 12}]
            })
            assert code == 200, sale
            code, _ = await request(app, "PUT", f"/sales/{sale['id']}/status?status=CONFIRMED", new_token)
            assert code == 200, _
            invoice_sales.append(sale["id"])
        invoices = await asyncio.gather(*(request(app, "POST", "/invoices/from-source", new_token,
            {"type": "SALE", "sale_id": source}) for source in [invoice_sales[0], invoice_sales[0], invoice_sales[1]]))
        assert sorted(code for code, _ in invoices) == [201, 201, 409], invoices
        numbers = [body["number"] for code, body in invoices if code == 201]
        assert len(set(numbers)) == 2, invoices
        purchase_invoices = await asyncio.gather(*(request(app, "POST", "/invoices/from-source", new_token,
            {"type": "PURCHASE", "purchase_id": purchase["id"]}) for _ in range(2)))
        assert sorted(code for code, _ in purchase_invoices) == [201, 409], purchase_invoices
        code, price_list = await request(app, "POST", "/pricelists/", new_token, {
            "name": "Venta inicial", "items": [{"product_id": new_product["id"], "price": 11}]
        })
        assert code == 200 and price_list["items"][0]["price"] == 11, price_list
        code, _ = await request(app, "GET", f"/pricelists/{price_list['id']}", token)
        assert code == 404
        code, brand = await request(app, "POST", "/brands/", new_token, {"name": "Marca inicial"})
        assert code == 200, brand
        code, brands = await request(app, "GET", "/brands/", token)
        assert code == 200 and not any(item["id"] == brand["id"] for item in brands)
        code, unit = await request(app, "POST", "/units-of-measure/", new_token, {"name": "Unidad", "abbreviation": "u"})
        assert code == 200, unit
        code, root = await request(app, "POST", "/categories/", new_token, {"name": "Raíz"})
        assert code == 200, root
        code, child = await request(app, "POST", "/categories/", new_token, {"name": "Hija", "parent_id": root["id"]})
        assert code == 200, child
        code, _ = await request(app, "POST", "/categories/", token, {"name": "Ajena", "parent_id": root["id"]})
        assert code == 404
        code, _ = await request(app, "PUT", f"/categories/{root['id']}", new_token, {"parent_id": child["id"]})
        assert code == 400
        code, _ = await request(app, "DELETE", f"/categories/{root['id']}", new_token)
        assert code == 409
        async with sessions() as db:
            new_user = await db.scalar(select(User.id).where(User.email == "ana@example.com"))
        code, _ = await request(app, "POST", f"/admin/users/{new_user}/impersonate", new_token, {"reason": "Soporte"})
        assert code == 403
        code, delegated = await request(app, "POST", f"/admin/users/{new_user}/impersonate", platform_token, {"reason": "Soporte"})
        assert code == 200
        delegated_token = delegated["access_token"]
        code, _ = await request(app, "GET", "/dashboard/onboarding", delegated_token)
        assert code == 200
        code, _ = await request(app, "POST", "/admin/users/impersonation/end", delegated_token)
        assert code == 200
        code, _ = await request(app, "GET", "/dashboard/onboarding", delegated_token)
        assert code == 401
        async with sessions.begin() as db:
            company_id = await db.scalar(select(Product.company_id).where(Product.id == UUID(new_product["id"])))
            inbound = IntegrationSource(company_id=company_id, name="Proveedor de prueba", base_url="https://example.test",
                is_active=True, configuration={"orders": {"mode": "inbound"},
                    "endpoints": {"orders": {"detail_path": "/orders/{id}"}}})
            db.add(inbound)
            await db.flush()
            db.add(IntegrationRecordLink(company_id=company_id, source_id=inbound.id, entity_type="product",
                external_id="external-product", external_sku="EXT-1", local_product_id=UUID(new_product["id"])))
            pending = IntegrationOrderLink(company_id=company_id, source_id=inbound.id, external_order_id="external-order",
                direction="INBOUND", status="PENDING_MAPPING", payload_hash="initial", raw_payload={})
            db.add(pending)
            await db.flush()
            inbound_id, pending_id = inbound.id, pending.id
            install = await db.scalar(select(CompanyAppInstall).join(AppDefinition).where(
                CompanyAppInstall.company_id == company_id, AppDefinition.slug == "ecommerce"))
            old_key = install.api_key_hash
            source = IntegrationSource(company_id=company_id, app_install_id=install.id,
                name="Conexión ficticia", base_url="https://example.test", status="ACTIVE", is_active=True)
            db.add(source)
            await db.flush()
            run = IntegrationSyncRun(company_id=company_id, source_id=source.id, sync_type="CATALOG", status="QUEUED")
            db.add(run)
            await db.flush()
            source_id, run_id, install_id = source.id, run.id, install.id
        with patch("app.services.integration_orders._fetch_order_detail", new=AsyncMock(return_value={
            "id": "external-order", "items": [{"sku": "EXT-1", "qty": 2, "unit_price": 5}], "total": 10
        })) as fetch_order:
            path = f"/integrations/sources/{inbound_id}/orders/{pending_id}/retry"
            code, imported = await request(app, "POST", path, new_token, {})
            assert code == 200 and imported["status"] == "IMPORTED", imported
            code, repeated = await request(app, "POST", path, new_token, {})
            assert code == 200 and repeated["sale_id"] == imported["sale_id"] and fetch_order.await_count == 1
        code, _ = await request(app, "POST", "/apps/uninstall/ecommerce", new_token, {})
        assert code == 200
        async with sessions() as db:
            assert not (await db.get(IntegrationSource, source_id)).is_active
            assert (await db.get(IntegrationSyncRun, run_id)).status == "CANCELLED"
            assert (await db.get(CompanyAppInstall, install_id)).api_key_hash is None
        code, installed_apps = await request(app, "GET", "/apps/installed", new_token)
        assert code == 200
        paused_ecommerce = next(item for item in installed_apps if item["slug"] == "ecommerce")
        assert paused_ecommerce["is_enabled"] is False
        code, _ = await request(app, "GET", "/storefront/", new_token)
        assert code == 403
        code, _ = await request(app, "GET", f"/storefront/public/{store['id']}/products", "")
        assert code == 404
        code, _ = await request(app, "POST", f"/storefront/public/{store['id']}/checkout/orders", "", checkout)
        assert code == 404
        code, _ = await request(app, "POST", "/products/bulk-publish", new_token, {
            "storefront_id": store["id"], "product_ids": [new_product["id"]]
        })
        assert code == 403

        code, _ = await request(app, "POST", "/apps/install/ecommerce", new_token, {})
        assert code == 200
        async with sessions() as db:
            assert not (await db.get(IntegrationSource, source_id)).is_active
            assert (await db.get(IntegrationSyncRun, run_id)).status == "CANCELLED"
            assert (await db.get(CompanyAppInstall, install_id)).api_key_hash != old_key
            assert await db.scalar(select(func.count()).select_from(Storefront).where(
                Storefront.company_id == company_id)) == 1

        # POS and storefront compete for the same last unit in a separate synthetic product.
        last_product, last_publication = uuid4(), uuid4()
        async with sessions.begin() as db:
            for candidate in (await db.scalars(select(Warehouse).where(Warehouse.branch_id == branch))).all():
                candidate.is_default = candidate.id == warehouse
            db.add(Product(id=last_product, company_id=company, name="Última unidad QA", sku="ULT-QA",
                           price=40, cost=20, track_inventory=True))
            db.add(Inventory(company_id=company, product_id=last_product, branch_id=branch, warehouse_id=warehouse,
                             quantity=1, reserved_quantity=0, average_cost=20))
            db.add(PublishedProduct(id=last_publication, storefront_id=store_id, product_id=last_product, slug="ultima-qa"))
        code, last_session = await request(app, "POST", "/pos/sessions/open", token,
                                           {"branch_id": str(branch), "opening_amount": 0})
        assert code == 200, last_session
        pos_last = {"idempotency_key": str(uuid4()), "branch_id": str(branch),
                    "items": [{"product_id": str(last_product), "quantity": 1, "price": 40}],
                    "payment_method": "CASH", "amount_paid": 40}
        web_last = {"items": [{"published_product_id": str(last_publication), "quantity": 1}],
                    "customer": {"full_name": "Comprador QA", "email": "last@example.com"},
                    "address": {"line1": "Calle de prueba"}, "payment_provider": "cod", "idempotency_key": str(uuid4())}
        outcomes = await asyncio.gather(request(app, "POST", "/pos/checkout", token, pos_last),
            request(app, "POST", f"/storefront/public/{store_id}/checkout/orders", "", web_last))
        assert sum(code == 200 for code, _ in outcomes) == 1, outcomes
        async with sessions() as db:
            stock = (await db.execute(select(Inventory.quantity, Inventory.reserved_quantity).where(
                Inventory.product_id == last_product))).one()
            assert stock.quantity - stock.reserved_quantity == 0

        # Verify the status endpoint links a provider result to the matching order.
        async with sessions.begin() as db:
            db.add(StorePaymentGateway(storefront_id=store_id, provider="wompi", display_name="Wompi",
                                       is_enabled=True, is_sandbox=True))
        provider_response = SimpleNamespace(status_code=200, json=lambda: {"data": {
            "status": "APPROVED", "reference": cod_checkout["order_id"],
            "amount_in_cents": int(round(cod_checkout["total"] * 100)), "currency": cod_checkout["currency"],
        }})
        with patch("app.api.v1.endpoints.storefront.requests.get", return_value=provider_response), \
             patch("app.api.v1.endpoints.storefront._apply_gateway_payment_status",
                   new=AsyncMock(return_value="approved")) as apply_payment:
            status_path = f"/storefront/public/{store_id}/checkout/payment-status?provider=wompi&transaction_id=qa"
            code, unmatched = await request(app, "GET", status_path, "")
            assert code == 200 and unmatched["order_id"] is None and not apply_payment.await_count
            async with sessions.begin() as db:
                linked = await db.scalar(select(StorefrontOrder).where(StorefrontOrder.sale_id == UUID(cod_checkout["order_id"])))
                linked.payment_provider = "wompi"
            code, verified = await request(app, "GET", status_path, "")
            assert code == 200 and verified["order_id"] == cod_checkout["order_id"]
            assert verified["order_total"] == cod_checkout["total"] and verified["order_currency"] == cod_checkout["currency"]
            assert apply_payment.await_count == 1
        async with sessions.begin() as db:
            linked = await db.scalar(select(StorefrontOrder).where(StorefrontOrder.sale_id == UUID(cod_checkout["order_id"])))
            linked.payment_status = "approved"
        code, receipt = await request(app, "POST", receipt_path, "", {"token": receipt_token})
        assert code == 200 and receipt["status"] == "approved" and receipt["total"] == cod_checkout["total"]
        async with sessions.begin() as db:
            linked = await db.scalar(select(StorefrontOrder).where(StorefrontOrder.sale_id == UUID(cod_checkout["order_id"])))
            linked.payment_status = "declined"
            rejected_sale = await db.scalar(select(Sale).where(Sale.id == UUID(cod_checkout["order_id"])))
            rejected_sale.status = SaleStatus.CANCELLED
        code, recovery_receipt = await request(app, "POST", receipt_path, "", {"token": receipt_token})
        assert code == 200 and recovery_receipt["status"] == "declined"
        assert recovery_receipt["recovery_items"] == [{"slug": "producto", "variant_id": None, "quantity": 1.0}]
        assert recovery_receipt["recovery_incomplete"] is False
        if os.getenv("LUMEFY_RUN_PM_PILOT") == "1":
            from pm_connected_pilot import run_pilot
            await run_pilot(app, sessions, request, new_token, store["id"], new_branch, branches[0]["id"])
    finally:
        settings.MAIL_DELIVERY_ENABLED = previous_mail_delivery
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()


async def verify_role_http_matrix(sessions, app, company):
    """Exercise real authentication and permissions for base and custom roles."""
    templates = [(role["name"], role["permissions"]) for role in DEFAULT_ROLE_TEMPLATES]
    templates.append(("PERSONALIZADO", {"view_products": True, "manage_inventory": True}))
    password = get_password_hash("test-password")
    async with sessions.begin() as db:
        for name, permissions in templates:
            role_id = uuid4()
            db.add(Role(id=role_id, name=name, company_id=company, permissions=permissions))
            db.add(User(email=f"matrix-{name.lower()}@example.com", hashed_password=password,
                        company_id=company, role_id=role_id))
    all_roles = {name for name, _ in templates}
    read_sales = {"ADMINISTRADOR", "GERENTE", "VENTAS_POS", "LOGISTICA", "REPORTES"}
    read_inventory = {"ADMINISTRADOR", "GERENTE", "LOGISTICA", "INVENTARIO_COMPRAS", "REPORTES"}
    # LOGISTICA has view_inventory, while the custom role only manages inventory.
    read_products = {"ADMINISTRADOR", "GERENTE", "VENTAS_POS", "INVENTARIO_COMPRAS", "PERSONALIZADO"}
    sale_invoices = {"ADMINISTRADOR", "GERENTE", "LOGISTICA"}
    purchase_invoices = {"ADMINISTRADOR", "GERENTE", "INVENTARIO_COMPRAS", "PERSONALIZADO"}
    write_inventory = purchase_invoices
    manage_clients = {"ADMINISTRADOR", "GERENTE", "VENTAS_POS"}
    read_reports = {"ADMINISTRADOR", "GERENTE", "REPORTES"}
    cases = [
        ("GET", "/sales/", read_sales, None),
        ("GET", "/inventory/", read_inventory, None),
        ("GET", "/purchases/", read_inventory, None),
        ("GET", "/products/", read_products, None),
        ("GET", "/clients/", manage_clients, None),
        ("GET", "/suppliers/", read_products, None),
        ("GET", "/returns", read_sales, None),
        ("GET", "/warehouses/", read_inventory, None),
        ("GET", "/manufacturing/boms", write_inventory, None),
        ("GET", "/companies/me", all_roles, None),
        ("GET", "/companies/me/billing", all_roles, None),
        ("GET", "/opportunities/", manage_clients, None),
        ("GET", "/reports/sales-summary", read_reports, None),
        ("GET", "/reports/inventory-value", read_reports, None),
        ("GET", "/invoices/?type=SALE", sale_invoices, None),
        ("GET", "/invoices/?type=PURCHASE", purchase_invoices, None),
        ("POST", "/categories/", write_inventory, {"name": "Categoría de prueba de rol"}),
        ("GET", "/admin/stats", set(), None),
    ]
    for name, _ in templates:
        token = create_access_token({"sub": f"matrix-{name.lower()}@example.com", "auth_version": 0})
        for method, path, allowed, body in cases:
            status, result = await request(app, method, path, token, body)
            expected = 200 if name in allowed else 403
            assert status == expected, (name, method, path, status, result)
    manage_sales = {"ADMINISTRADOR", "GERENTE", "LOGISTICA"}
    missing_id = uuid4()
    for name, _ in templates:
        token = create_access_token({"sub": f"matrix-{name.lower()}@example.com", "auth_version": 0})
        for path in (f"/returns/{missing_id}/approve", f"/returns/{missing_id}/reject",
                     f"/sales/{missing_id}/complete"):
            status, result = await request(app, "POST", path, token)
            expected = 404 if name in manage_sales else 403
            assert status == expected, (name, path, status, result)
    assert len(all_roles) == 7
