"""Opt-in synthetic pilot. All HTTP listeners bind to loopback and use the test schema."""
import asyncio
import base64
import json
import os
import socket
import subprocess
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from unittest.mock import AsyncMock, patch
from uuid import UUID
from uuid import uuid4
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import select

from app.models.integration import IntegrationSource, IntegrationRecordLink, IntegrationSyncRun
from app.models.user import User
from app.models.app_webhook_delivery import AppWebhookDelivery
from app.models.outbox_event import OutboxEvent
from app.core.auth import create_access_token
from app.core.security import get_password_hash
from app.api.v1.endpoints import developer_marketplace, external_apps
from app.services.external_app_events import queue_product_webhooks, deliver_pending_product_webhooks
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.inventory import Inventory
from app.models.storefront import Storefront, StorefrontDomain, StorePaymentGateway
from app.models.supplier_product_link import SupplierProductLink
from app.services.integration_service import settings
from app.services.integration_service import _sync_products, _sync_inventory, execute_sync_run


async def run_pilot(app, sessions, request, token, store_id, branch_id, warehouse_id):
    calls = {}

    class Provider(BaseHTTPRequestHandler):
        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            key = self.headers["Idempotency-Key"]
            calls.setdefault(key, body)
            self.reply({"data": {"id": self.path.split("/")[1] + "-order"}})

        def do_GET(self):
            label = self.path.split("/")[1]
            if label == "legacy":
                if self.path.startswith("/legacy/products"):
                    self.reply({"data": [{"id": "legacy-p", "name": "Sábana heredada", "sku": "LEG-P",
                        "variants": [{"id": "legacy-v", "sku": "LEG-160", "name": "160",
                                      "attributes": [{"name": "Medida", "value": "160"},
                                                     {"name": "Color", "value": "Blanco"}]}]}]})
                else:
                    self.reply({"data": [{"variant_id": "legacy-v", "sku": "LEG-160", "quantity": 7}]})
                return
            body = next((body for key, body in calls.items() if key.endswith(self.path.split("/")[-1])
                         or (body.get("lines") and body["lines"][0]["sku"] == label + "-sku")), None)
            if not body:
                self.send_error(404)
                return
            self.reply({"data": {"status": "DELIVERED", "revision": 1, "packages": [
                {"id": label + "-package", "tracking": label + "-tracking",
                 "lines": [{"item_id": line["item_id"], "quantity": line["quantity"]} for line in body["lines"]]}]}})

        def reply(self, data):
            payload = json.dumps(data).encode()
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *_):
            pass

    provider = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
    thread = Thread(target=provider.serve_forever, daemon=True)
    thread.start()
    server = None
    server_task = None
    listener = None
    try:
        code, result = await request(app, "POST", "/apps/install/ecommerce", token, {})
        assert code in (200, 409), (code, result)
        code, brand = await request(app, "POST", "/brands/", token, {"name": "Casa Azul piloto"})
        assert code == 200, brand
        code, product = await request(app, "POST", "/products/", token, {
            "name": "Producto piloto PM", "sku": "PILOTO-PM", "price": 30, "brand_id": brand["id"]
        })
        assert code == 200, product
        suppliers = []
        for name in ("Norte piloto", "Sur piloto"):
            code, supplier = await request(app, "POST", "/suppliers/", token, {"name": name})
            assert code == 200, supplier
            suppliers.append(UUID(supplier["id"]))
        async with sessions.begin() as db:
            company_id = await db.scalar(select(Product.company_id).where(Product.id == UUID(product["id"])))
            variants = [ProductVariant(product_id=UUID(product["id"]), name=name, sku=sku,
                attributes={"Medida": name, "Color": color}) for name, sku, color in
                (("160", "PM-160", "Rojo"), ("190", "PM-190", "Azul"))]
            db.add_all(variants)
            db.add(StorefrontDomain(storefront_id=UUID(store_id), domain="qa.example.test",
                is_verified=True, is_primary=True, provisioning_status="ACTIVE"))
            await db.flush()
            variant_ids = [v.id for v in variants]
            for supplier, variant, label in zip(suppliers, variant_ids, ("north", "south")):
                db.add(SupplierProductLink(company_id=company_id, supplier_id=supplier,
                    product_id=UUID(product["id"]), variant_id=variant, supplier_sku=label + "-sku",
                    unit_cost=10, currency="USD", is_preferred=True))
                db.add(IntegrationSource(company_id=company_id, name=label, provider_key="custom_rest",
                    base_url=f"http://127.0.0.1:{provider.server_port}", auth_type="none", credentials={},
                    default_supplier_id=supplier, is_active=True, status="ACTIVE", configuration={
                        "orders": {"mode": "outbound", "export": {"sandbox": True,
                        "idempotency_supported": True, "create_path": f"/{label}/orders",
                        "status_path": f"/{label}/orders/{{id}}"}}}))
            db.add(SupplierProductLink(company_id=company_id, supplier_id=suppliers[1],
                product_id=UUID(product["id"]), variant_id=variant_ids[0], supplier_sku="south-alternate",
                unit_cost=11, currency="USD", is_preferred=False))
        purchase_ids = []
        for supplier, variant in zip(suppliers, variant_ids):
            code, purchase = await request(app, "POST", "/purchases/", token, {
                "branch_id": branch_id, "supplier_id": str(supplier),
                "items": [{"product_id": product["id"], "variant_id": str(variant), "quantity": 5, "unit_cost": 10}]
            })
            assert code == 200, purchase
            for status in ("VALIDATION", "CONFIRMED"):
                code, purchase = await request(app, "PUT", f"/purchases/{purchase['id']}/status?status={status}", token)
                assert code == 200, purchase
            code, result = await request(app, "POST", f"/purchases/{purchase['id']}/receive", token, {
                "items": [{"item_id": purchase["items"][0]["id"], "qty_received": 5}]
            })
            assert code == 200, result
            purchase_ids.append(purchase["id"])
        code, publication = await request(app, "POST", "/storefront/published-products", token, {
            "storefront_id": store_id, "product_id": product["id"], "slug": "producto-piloto-pm"
        })
        assert code == 200, publication
        catalog_path = f"/storefront/public/{store_id}/products"
        for query, expected in (("size=160&color=Rojo", 1), ("size=190&color=Rojo", 0),
                                ("q=pm-190", 1), ("q=piloto", 1)):
            code, catalog = await request(app, "GET", catalog_path + "?" + query, None)
            assert code == 200 and catalog["total_products"] == expected, (query, catalog)
        async with sessions.begin() as db:
            stock = await db.scalar(select(Inventory).where(Inventory.product_id == UUID(product["id"]),
                                                            Inventory.variant_id == variant_ids[1]))
            stock.reserved_quantity = stock.quantity
        code, catalog = await request(app, "GET", catalog_path + "?size=190&color=Azul", None)
        assert code == 200 and catalog["total_products"] == 0, catalog
        async with sessions.begin() as db:
            stock = await db.scalar(select(Inventory).where(Inventory.product_id == UUID(product["id"]),
                                                            Inventory.variant_id == variant_ids[1]))
            stock.reserved_quantity = 0
        async with sessions.begin() as db:
            gateway = await db.scalar(select(StorePaymentGateway).where(
                StorePaymentGateway.storefront_id == UUID(store_id), StorePaymentGateway.provider == "cod"))
            if gateway:
                gateway.is_enabled, gateway.is_sandbox = True, True
        if not gateway:
            code, result = await request(app, "POST", "/storefront/payment-gateways", token, {
                "storefront_id": store_id, "provider": "cod", "display_name": "Contraentrega",
                "is_enabled": True, "is_sandbox": True
            })
            assert code == 200, result
        listener = socket.socket()
        listener.bind(("127.0.0.1", 0))
        listener.listen(128)
        api = FastAPI()
        api.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])
        api.mount("/api/v1", app)
        server = uvicorn.Server(uvicorn.Config(api, log_level="error", lifespan="off"))
        server_task = asyncio.create_task(server.serve(sockets=[listener]))
        while not server.started:
            if server_task.done():
                await server_task
                raise RuntimeError("No inició el servidor de prueba")
            await asyncio.sleep(.05)
        with tempfile.TemporaryDirectory() as tmp:
            result_file = Path(tmp) / "order.json"
            env = {**os.environ, "PM_API": f"http://127.0.0.1:{listener.getsockname()[1]}/api/v1",
                "PM_TOKEN": token, "PM_RESULT": str(result_file), "PM_PURCHASES": json.dumps(purchase_ids)}
            root = Path(__file__).resolve().parents[2]
            process = await asyncio.to_thread(subprocess.run, ["node", "scripts/verify-connected-pilot.mjs"],
                cwd=root / "frontend_mantis", env=env, capture_output=True, timeout=180)
            assert process.returncode == 0, (process.stdout + process.stderr).decode(errors="replace")[-5000:]
            order = json.loads(result_file.read_text(encoding="utf-8"))
        async with sessions() as db:
            stores = (await db.scalars(select(Storefront).where(Storefront.company_id == company_id))).all()
            assert len(stores) == 1 and str(stores[0].id) == store_id
        sale_id = order["order_id"]
        with patch.object(settings, "INTEGRATION_ALLOW_PRIVATE_NETWORKS", True):
            code, plan = await request(app, "GET", f"/integrations/sales/{sale_id}/supplier-order-plan", token)
            assert code == 200 and len(plan["groups"]) == 2, plan
            for group in plan["groups"]:
                path = f"/integrations/sources/{group['source_id']}/orders/export/{sale_id}"
                code, link = await request(app, "POST", path, token, {})
                assert code == 200, link
                code, replay = await request(app, "POST", path, token, {})
                assert code == 200 and replay["id"] == link["id"]
                code, tracking = await request(app, "POST",
                    f"/integrations/sources/{group['source_id']}/orders/{link['id']}/refresh", token, {})
                assert code == 200 and tracking["provider_status"] == "DELIVERED", tracking
                assert tracking["packages"][0]["lines"][0]["item_id"] == group["lines"][0]["item_id"]
        assert len(calls) == 2
        code, sale = await request(app, "GET", f"/sales/{sale_id}", token)
        assert code == 200 and len(sale["items"]) == 2, sale
        code, result = await request(app, "PUT", f"/sales/{sale_id}/status?status=PICKING", token)
        assert code == 200, result
        for item in sale["items"]:
            code, result = await request(app, "POST", "/logistics/picking/update-item", token,
                {"sale_item_id": item["id"], "quantity_picked": item["quantity"]})
            assert code == 200, result
        code, result = await request(app, "PUT", f"/sales/{sale_id}/status?status=PACKING", token)
        assert code == 200, result
        code, result = await request(app, "POST", "/logistics/packages", token, {
            "sale_id": sale_id, "items": [{"sale_item_id": i["id"], "quantity": i["quantity"]} for i in sale["items"]]})
        assert code == 200, result
        code, result = await request(app, "PUT", f"/sales/{sale_id}/status?status=DISPATCHED", token)
        assert code == 200, result
        code, result = await request(app, "POST", f"/sales/{sale_id}/deliver", token, {})
        assert code == 200, result
        async with sessions() as db:
            stock = (await db.scalars(select(Inventory).where(Inventory.product_id == UUID(product["id"])))).all()
            assert len(stock) == 2 and all(row.quantity == 4 and row.reserved_quantity == 0 for row in stock)
        # A second supplier can supply the same variant. Partial receipt and return reconcile stock.
        code, purchase = await request(app, "POST", "/purchases/", token, {
            "branch_id": branch_id, "supplier_id": str(suppliers[1]),
            "items": [{"product_id": product["id"], "variant_id": str(variant_ids[0]), "quantity": 3, "unit_cost": 10}]})
        assert code == 200, purchase
        for status in ("VALIDATION", "CONFIRMED"):
            code, purchase = await request(app, "PUT", f"/purchases/{purchase['id']}/status?status={status}", token)
            assert code == 200, purchase
        item_id = purchase["items"][0]["id"]
        for quantity in (2, 1):
            code, result = await request(app, "POST", f"/purchases/{purchase['id']}/receive", token,
                {"items": [{"item_id": item_id, "qty_received": quantity}]})
            assert code == 200, result
        code, result = await request(app, "POST", f"/purchases/{purchase['id']}/return", token,
            {"reason": "Devolución sintética", "items": [{"item_id": item_id, "qty_returned": 3}]},
            idempotency_key=str(uuid4()))
        assert code == 200, result
        async with sessions() as db:
            stock = (await db.scalars(select(Inventory).where(Inventory.product_id == UUID(product["id"])))).all()
            assert len(stock) == 2 and all(row.quantity == 4 and row.reserved_quantity == 0 for row in stock)
            saved = await db.get(Product, UUID(product["id"]))
            assert saved.brand_id == UUID(brand["id"]) and saved.price == 30
        with patch.object(settings, "INTEGRATION_ALLOW_PRIVATE_NETWORKS", True):
            legacy_product, legacy_variant = await verify_legacy_provider(
                app, sessions, request, token, company_id, branch_id, warehouse_id, provider.server_port,
                UUID(brand["id"]),
            )
            await verify_synced_storefront_order(app, sessions, request, token, store_id, legacy_product,
                                                 legacy_variant, UUID(brand["id"]))
        with patch("app.api.v1.endpoints.apps._dispatch_signed_webhook",
                   new=AsyncMock(return_value={"success": True, "status_code": 200})):
            await verify_editor_and_second_company(app, sessions, request, token, company_id,
                f"http://127.0.0.1:{listener.getsockname()[1]}/api/v1")
    finally:
        if server:
            server.should_exit = True
        if server_task:
            await server_task
        if listener:
            listener.close()
        provider.shutdown()
        provider.server_close()
        thread.join()


async def verify_legacy_provider(app, sessions, request, token, company_id, branch_id, warehouse_id, port, brand_id):
    async with sessions.begin() as db:
        product = Product(company_id=company_id, name="Sábana heredada", sku="LEG-P", price=55, brand_id=brand_id)
        db.add(product)
        await db.flush()
        variant = ProductVariant(product_id=product.id, name="160", sku="LEG-160",
                                 attributes={"Medida": "160", "Color": "Blanco", "Nota": "manual"})
        db.add(variant)
        await db.flush()
        source = IntegrationSource(company_id=company_id, name="ElegantHome heredado",
            provider_key="eleganthome", base_url=f"http://127.0.0.1:{port}", auth_type="none",
            credentials={}, is_active=True, status="ACTIVE", configuration={
                "inventory_branch_id": branch_id, "inventory_warehouse_id": warehouse_id,
                "endpoints": {"products": {"path": "/legacy/products", "data_path": "data"},
                              "inventory": {"path": "/legacy/inventory", "data_path": "data"}},
                "field_map": {"variant.attributes": "variants[].attributes[]"},
                "attribute_selection": {"variant.attributes": ["Medida"]},
                "attribute_keys": {"variant.attributes": ["Medida", "Color"]},
                "pending_attribute_cleanup": {"variant": ["Color"]}})
        db.add(source)
        await db.flush()
        db.add_all([
            IntegrationRecordLink(source_id=source.id, company_id=company_id, entity_type="product",
                external_id="legacy-p", local_product_id=product.id),
            IntegrationRecordLink(source_id=source.id, company_id=company_id, entity_type="variant",
                external_id="legacy-v", local_variant_id=variant.id, local_product_id=product.id,
                imported_attributes={"Medida": "160", "Color": "Blanco"})])
        source_id, product_id, variant_id = source.id, product.id, variant.id
    code, _ = await request(app, "POST", "/apps/install/eleganthome", token, {})
    assert code == 200
    for _ in range(2):
        async with sessions.begin() as db:
            source = await db.get(IntegrationSource, source_id)
            assert source.app_install_id is not None
            run = IntegrationSyncRun(source_id=source_id, sync_type="FULL", status="SUCCESS")
            db.add(run)
            await db.flush()
            products, variants, embedded = await _sync_products(db, source, run)
            await _sync_inventory(db, source, run, products, variants, embedded)
            assert run.items_failed == 0
            assert products["legacy-p"].id == product_id
            assert variants["legacy-v"].id == variant_id
    async with sessions() as db:
        variant = await db.get(ProductVariant, variant_id)
        assert variant.attributes.get("Nota") == "manual" and "Color" not in variant.attributes
        stock = await db.scalar(select(Inventory).where(Inventory.product_id == product_id,
            Inventory.variant_id == variant_id, Inventory.warehouse_id == UUID(warehouse_id)))
        assert stock and stock.quantity == 7
        links = (await db.scalars(select(IntegrationRecordLink).where(
            IntegrationRecordLink.source_id == source_id))).all()
        assert len(links) == 2
    return product_id, variant_id


async def verify_synced_storefront_order(app, sessions, request, token, store_id, product_id, variant_id, brand_id):
    code, publication = await request(app, "POST", "/storefront/published-products", token, {
        "storefront_id": store_id, "product_id": str(product_id), "slug": "sabana-sincronizada-qa",
    })
    assert code == 200, publication
    for query in ("q=s%C3%A1bana", "q=sabana", "q=LEG-160"):
        code, catalog = await request(app, "GET", f"/storefront/public/{store_id}/products?{query}", None)
        assert code == 200 and any(item["id"] == publication["id"] for item in catalog["items"]), (query, catalog)
    base = f"/storefront/public/{store_id}/checkout"
    with patch("app.api.v1.endpoints.storefront.EmailService.send_email", new=AsyncMock()):
        code, account = await request(app, "POST", f"/storefront/public/{store_id}/auth/register", "", {
            "full_name": "Comprador sintético", "email": "sincronizado@example.com", "password": "synthetic-password",
        })
    assert code == 200, account
    items = [{"published_product_id": publication["id"], "variant_id": str(variant_id), "quantity": 1}]
    address = {"line1": "Calle sintética 123", "city": "Bogotá", "country": "CO"}
    code, preview = await request(app, "POST", base + "/preview", "", {
        "items": items, "address": address, "payment_provider": "cod",
    })
    assert code == 200, preview
    payload = {"items": items, "address": address, "payment_provider": "cod", "idempotency_key": str(uuid4()),
               "customer": {"full_name": "Comprador sintético", "email": "sincronizado@example.com"}}
    with patch("app.api.v1.endpoints.storefront.EmailService.send_email", new=AsyncMock()):
        code, order = await request(app, "POST", base + "/orders", account["access_token"], payload)
        assert code == 200, order
        code, replay = await request(app, "POST", base + "/orders", account["access_token"], payload)
        assert code == 200 and replay["order_id"] == order["order_id"], replay
        code, intent = await request(app, "POST", base + "/payment-intent", "", {
            "provider": "cod", "order_id": order["order_id"],
        })
        assert code == 200, intent
    assert preview["currency"] == order["currency"] == intent["currency"]
    assert preview["total"] == order["total"] == intent["amount"]
    code, _ = await request(app, "POST", "/apps/uninstall/eleganthome", token, {})
    assert code == 200
    async with sessions() as db:
        assert (await db.get(Product, product_id)).brand_id == brand_id
        assert await db.get(ProductVariant, variant_id) is not None
        link = await db.scalar(select(IntegrationRecordLink).where(
            IntegrationRecordLink.local_product_id == product_id, IntegrationRecordLink.entity_type == "product"))
        assert link is not None
        assert not (await db.get(IntegrationSource, link.source_id)).is_active
        assert (await db.scalars(select(IntegrationSyncRun).where(IntegrationSyncRun.source_id == link.source_id))).all()
    sale_id = order["order_id"]
    with patch("app.api.v1.endpoints.storefront.EmailService.send_email", new=AsyncMock()):
        code, sale = await request(app, "GET", f"/sales/{sale_id}", token)
        assert code == 200 and len(sale["items"]) == 1, sale
        for status in ("PICKING", "PACKING"):
            code, result = await request(app, "PUT", f"/sales/{sale_id}/status?status={status}", token)
            assert code == 200, result
            if status == "PICKING":
                item = sale["items"][0]
                code, result = await request(app, "POST", "/logistics/picking/update-item", token,
                                             {"sale_item_id": item["id"], "quantity_picked": item["quantity"]})
                assert code == 200, result
        code, result = await request(app, "POST", "/logistics/packages", token, {
            "sale_id": sale_id, "carrier": "Transportista QA", "tracking_number": "QA-SYNC-001",
            "items": [{"sale_item_id": item["id"], "quantity": item["quantity"]}],
        })
        assert code == 200, result
        code, result = await request(app, "PUT", f"/sales/{sale_id}/status?status=DISPATCHED", token)
        assert code == 200, result
        code, result = await request(app, "POST", f"/sales/{sale_id}/deliver", token, {})
        assert code == 200, result
    code, detail = await request(app, "GET", f"/storefront/public/{store_id}/account/orders/{sale_id}", account["access_token"])
    assert code == 200 and detail["order_id"] == sale_id, detail
    assert detail["status"] in ("delivered", "completed")
    assert any(package["tracking_number"] == "QA-SYNC-001" for package in detail["packages"])
    async with sessions() as db:
        stock = await db.scalar(select(Inventory).where(Inventory.product_id == product_id, Inventory.variant_id == variant_id))
        assert stock.quantity == 6 and stock.reserved_quantity == 0
    return_body = {"sale_id": sale_id, "reason": "Devolución sintética",
                   "items": [{"sale_item_id": item["id"], "quantity": 1}]}
    key = str(uuid4())
    code, returned = await request(app, "POST", "/returns", token, return_body, idempotency_key=key)
    assert code == 200, returned
    code, replay = await request(app, "POST", "/returns", token, return_body, idempotency_key=key)
    assert code == 200 and replay["id"] == returned["id"], replay
    code, result = await request(app, "POST", f"/returns/{returned['id']}/approve", token)
    assert code == 200, result
    async with sessions() as db:
        stock = await db.scalar(select(Inventory).where(Inventory.product_id == product_id, Inventory.variant_id == variant_id))
        assert stock.quantity == 7 and stock.reserved_quantity == 0


async def verify_editor_and_second_company(app, sessions, request, token, company_id, api):
    app.include_router(developer_marketplace.router, prefix="/developer-marketplace")
    app.include_router(external_apps.router, prefix="/external-apps")
    async with sessions.begin() as db:
        db.add(User(email="pm-reviewer@example.com", full_name="Revisor de prueba",
                    hashed_password=get_password_hash("synthetic-password"), is_superuser=True))
    reviewer = create_access_token({"sub": "pm-reviewer@example.com", "auth_version": 0})
    code, registered = await request(app, "POST", "/register", "", {
        "first_name": "Eva", "last_name": "Piloto", "email": "pm-second@example.com",
        "password": "synthetic-password", "company_name": "Empresa piloto B"})
    assert code == 200, registered
    other = registered["access_token"]
    code, org = await request(app, "POST", "/developer-marketplace/organizations", token, {"name": "Editor piloto"})
    assert code == 201, org
    code, definition = await request(app, "POST", f"/developer-marketplace/organizations/{org['id']}/apps",
                                     token, {"slug": "pm-pilot-app"})
    assert code == 201, definition
    manifest = {"name": "App piloto", "description": "Lectura sintética del catálogo",
        "support_url": "https://example.test/support", "privacy_url": "https://example.test/privacy",
        "docs_url": "https://example.test/docs", "events_url": "https://example.test/events",
        "requested_scopes": ["products:read"], "capabilities": ["external_api", "webhooks"]}
    path = f"/developer-marketplace/apps/{definition['id']}/versions"
    code, first = await request(app, "POST", path, token, {"version": "1.0.0", "manifest": manifest})
    assert code == 201, first
    sandbox_path = f"{path}/{first['id']}/sandbox"
    code, _ = await request(app, "POST", sandbox_path, other, {})
    assert code == 404
    code, sandbox = await request(app, "POST", sandbox_path, token, {})
    assert code == 200, sandbox
    code, catalog = await request(app, "GET", "/external-apps/sandbox/v1/products", sandbox["access_token"])
    assert code == 200 and [p["sku"] for p in catalog["data"]] == ["SANDBOX-001"]
    root = Path(__file__).resolve().parents[2]
    sample = await asyncio.to_thread(subprocess.run, [
        os.sys.executable, str(root / "examples/marketplace/catalog_reader.py")],
        env={**os.environ, "LUMEFY_API_BASE_URL": api, "LUMEFY_ACCESS_TOKEN": sandbox["access_token"],
             "LUMEFY_SANDBOX": "1"}, capture_output=True, text=True, timeout=20)
    assert sample.returncode == 0 and json.loads(sample.stdout)["sku"] == "SANDBOX-001"
    code, _ = await request(app, "GET", "/external-apps/v1/products", sandbox["access_token"])
    assert code == 401
    code, _ = await request(app, "GET", "/products/", sandbox["access_token"])
    assert code == 401
    code, _ = await request(app, "POST", f"{path}/{first['id']}/submit", token, {})
    assert code == 200
    review = f"/developer-marketplace/review/{first['id']}"
    code, _ = await request(app, "POST", review, token, {"action": "review", "reason": "Prueba propia"})
    assert code == 403
    for action in ("review", "request_changes"):
        code, result = await request(app, "POST", review, reviewer, {"action": action, "reason": "Revisión piloto"})
        assert code == 200, result
    code, _ = await request(app, "PUT", f"{path}/{first['id']}", token, {"version": "1.0.0", "manifest": manifest})
    assert code == 200
    code, _ = await request(app, "POST", f"{path}/{first['id']}/submit", token, {})
    assert code == 200
    code, _ = await request(app, "PUT", f"{path}/{first['id']}", token, {"version": "1.0.0", "manifest": manifest})
    assert code == 409
    code, second = await request(app, "POST", path, token, {"version": "1.1.0", "manifest": manifest})
    assert code == 201, second
    code, _ = await request(app, "POST", f"{path}/{second['id']}/submit", token, {})
    assert code == 200
    for action in ("review", "approve", "publish"):
        code, result = await request(app, "POST", f"/developer-marketplace/review/{second['id']}", reviewer,
                                     {"action": action, "reason": "Validación piloto"})
        assert code == 200, result
    code, installation = await request(app, "POST", "/apps/install/pm-pilot-app", other, {
        "target_version": "1.1.0", "granted_scopes": ["products:read"]})
    assert code == 200, installation
    code, first_install = await request(app, "POST", "/apps/install/pm-pilot-app", token, {
        "target_version": "1.1.0", "granted_scopes": ["products:read"]})
    assert code == 200, first_install
    async with sessions.begin() as db:
        source = IntegrationSource(company_id=company_id, app_install_id=UUID(first_install["install_id"]),
            name="Conexión piloto A", provider_key="custom_rest", base_url="http://127.0.0.1",
            credentials={}, is_active=True, status="ACTIVE")
        db.add(source)
        await db.flush()
        run = IntegrationSyncRun(source_id=source.id, sync_type="FULL", status="QUEUED")
        db.add(run)
        await db.flush()
        source_id, run_id = source.id, run.id
    async def http(path, *, scope=None, access=None):
        def perform():
            headers = {}
            data = None
            if scope:
                credentials = installation["oauth_client_id"] + ":" + installation["new_client_secret"]
                headers["Authorization"] = "Basic " + base64.b64encode(credentials.encode()).decode()
                data = urlencode({"grant_type": "client_credentials", "scope": scope}).encode()
            if access:
                headers["Authorization"] = "Bearer " + access
            try:
                with urlopen(Request(api + path, data=data, headers=headers), timeout=10) as response:
                    return response.status, json.load(response)
            except HTTPError as error:
                return error.code, json.load(error)
        return await asyncio.to_thread(perform)
    code, response = await http("/external-apps/oauth/token", scope="products:read")
    assert code == 200, response
    access = response["access_token"]
    code, response = await http("/external-apps/v1/products", access=access)
    assert code == 200, response
    assert all(p["name"] != "Producto piloto PM" for p in response["data"])
    code, _ = await http("/external-apps/oauth/token", scope="products:write")
    assert code == 403
    code, product = await request(app, "POST", "/products/", other, {"name": "Producto empresa B", "price": 10})
    assert code == 200, product
    async with sessions.begin() as db:
        events = (await db.scalars(select(OutboxEvent).where(OutboxEvent.aggregate_id == UUID(product["id"])))).all()
        for event in events:
            await queue_product_webhooks(db, event)
    received = []
    def deliver(url, body, headers):
        received.append((url, body, headers))
        return True, 200, None
    async with sessions() as db:
        await deliver_pending_product_webhooks(db, deliver)
        deliveries = (await db.scalars(select(AppWebhookDelivery).where(
            AppWebhookDelivery.company_id == company_id))).all()
        assert not deliveries
    assert len(received) == 1 and received[0][2].get("X-Lumefy-Signature")
    code, _ = await request(app, "POST", "/apps/uninstall/pm-pilot-app", token, {})
    assert code == 200
    async with sessions() as db:
        assert not (await db.get(IntegrationSource, source_id)).is_active
        assert (await db.get(IntegrationSyncRun, run_id)).status == "CANCELLED"
    code, _ = await request(app, "POST", "/apps/install/pm-pilot-app", token, {
        "target_version": "1.1.0", "granted_scopes": ["products:read"]})
    assert code == 200
    async with sessions() as db:
        source = await db.get(IntegrationSource, source_id)
        assert not source.is_active
        source.is_active = True  # Explicit connection reactivation must not revive an old run.
        await db.commit()
        run = await db.get(IntegrationSyncRun, run_id)
        await execute_sync_run(db, run)
        assert run.status == "CANCELLED"
    code, _ = await http("/external-apps/v1/products", access=access)
    assert code == 200  # Removing A must not revoke B's installation.
    code, _ = await request(app, "POST", "/apps/uninstall/pm-pilot-app", other, {})
    assert code == 200
    code, _ = await http("/external-apps/v1/products", access=access)
    assert code == 401
