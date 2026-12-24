import unittest
import asyncio
import hashlib
import hmac
from types import SimpleNamespace
from uuid import uuid4
from unittest.mock import AsyncMock, patch
from datetime import datetime
import pytest

from fastapi import HTTPException
from pydantic import ValidationError

from app.api.v1.endpoints.storefront import (
    _cancel_storefront_sale_and_release_reservation,
    _build_whatsapp_order_message,
    _map_sale_status_to_order_status,
    _extract_variant_facets,
    _available_variant_facets,
    _reserve_storefront_sale,
    _format_payu_confirmation_amount,
    _has_valid_basic_auth,
    _has_valid_mercadopago_webhook_signature,
    _has_valid_payu_confirmation_signature,
    _has_valid_wompi_event_signature,
    _resolve_public_checkout_adjustments,
    _public_product_has_available_stock,
    _serialize_public_product,
    _validate_addi_checkout_amount,
    _validate_payment_gateway_provider,
    read_public_storefront_account_order_detail,
)
from app.schemas.storefront import (
    PublicCheckoutCustomer,
    PublicCheckoutPreviewRequest,
    PublicPaymentIntentRequest,
    PublicProduct,
    PublicShippingDestination,
    PublicShippingMethod,
)
from app.models.sale import SaleStatus
from app.models.inventory_movement import InventoryMovement, MovementType


@pytest.mark.asyncio
async def test_account_order_detail_returns_lines_and_packages_for_scoped_order():
    storefront_id, sale_id, account_id, company_id = uuid4(), uuid4(), uuid4(), uuid4()
    product = SimpleNamespace(name="Mouse QA")
    variant = SimpleNamespace(name="Negro / M", sku="MOU-QA")
    sale = SimpleNamespace(
        id=sale_id, status=SaleStatus.DELIVERED, created_at=datetime(2026, 12, 22),
        delivered_at=None, total=125, subtotal=110, shipping_cost=15, tax=0, discount=0,
        items=[SimpleNamespace(product=product, variant=variant, quantity=2, price=55, discount=0, total=110)],
    )
    storefront_order = SimpleNamespace(
        sale=sale, payment_status="approved", currency="COP", shipping_line1="Calle QA 1",
        shipping_city="Ciudad QA", shipping_state=None, shipping_country="CO", shipping_postal_code=None,
    )
    packages = [SimpleNamespace(carrier="Transportista QA", service_level="Estándar", tracking_number="GUIA-QA")]
    db = SimpleNamespace(execute=AsyncMock(side_effect=[
        SimpleNamespace(scalar_one_or_none=lambda: storefront_order),
        SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: packages)),
    ]))
    storefront = SimpleNamespace(id=storefront_id, company_id=company_id, currency="USD")
    account = SimpleNamespace(id=account_id, email="cliente@example.test")
    with patch("app.api.v1.endpoints.storefront._get_current_storefront_customer", new=AsyncMock(return_value=(storefront, account))):
        detail = await read_public_storefront_account_order_detail(storefront_id, sale_id, db, account)

    assert detail.order_id == sale_id
    assert detail.currency == "COP"
    assert [(line.product_name, line.variant_name, line.sku, line.quantity, line.total) for line in detail.lines] == [
        ("Mouse QA", "Negro / M", "MOU-QA", 2, 110),
    ]
    assert [(package.carrier, package.tracking_number) for package in detail.packages] == [("Transportista QA", "GUIA-QA")]
    statement = str(db.execute.await_args_list[0].args[0])
    assert "storefront_orders.storefront_id" in statement
    assert "storefront_orders.customer_account_id" in statement


class StorefrontValidationTests(unittest.TestCase):
    def test_sale_status_maps_to_customer_order_status(self):
        cases = {
            SaleStatus.QUOTE: "quote",
            SaleStatus.DRAFT: "draft",
            SaleStatus.DELIVERED: "delivered",
            SaleStatus.COMPLETED: "completed",
            SaleStatus.CANCELLED: "cancelled",
            SaleStatus.CONFIRMED: "confirmed",
            SaleStatus.PICKING: "picking",
            SaleStatus.PACKING: "packing",
            SaleStatus.DISPATCHED: "shipped",
            "cancelled": "cancelled",
        }
        for sale_status, expected in cases.items():
            with self.subTest(status=sale_status):
                self.assertEqual(_map_sale_status_to_order_status(sale_status), expected)

    def test_whatsapp_order_message_contains_cart_payment_and_shipping_details(self):
        product = SimpleNamespace(name="Cortina Blackout", sku="COR-001")
        variant = SimpleNamespace(name="Gris / 1.40 x 2.20", sku="COR-001-GRIS")
        sale = SimpleNamespace(
            id=uuid4(),
            items=[SimpleNamespace(product=product, variant=variant, quantity=2, price=25400, total=50800)],
            subtotal=50800,
            discount=1000,
            shipping_cost=8000,
            tax=9122,
            total=62922,
        )
        storefront = SimpleNamespace(name="VaryaGo", currency="COP")
        storefront_order = SimpleNamespace(
            currency="COP",
            customer_name="Ana Pérez",
            customer_email="ana@example.com",
            customer_phone="3001234567",
            customer_document_id="123456789",
            shipping_line1="Carrera 10 # 20-30",
            shipping_city="Cali",
            shipping_state="Valle del Cauca",
            shipping_country="CO",
            shipping_postal_code="760001",
            shipping_method_name="Entrega estándar",
            shipping_rule_name="Cali urbana",
            buyer_note="Entregar después de las 5 pm",
        )

        message = _build_whatsapp_order_message(storefront, storefront_order, sale, "WhatsApp")

        self.assertIn("*Detalle del carrito:*", message)
        self.assertIn("Cortina Blackout", message)
        self.assertIn("Variante: Gris / 1.40 x 2.20", message)
        self.assertIn("Cantidad: 2", message)
        self.assertIn("Total línea: COP $50.800", message)
        self.assertIn("*Total: COP $62.922*", message)
        self.assertIn("Método de pago: WhatsApp", message)
        self.assertIn("Ana Pérez", message)
        self.assertIn("Carrera 10 # 20-30", message)
        self.assertIn("Entrega estándar", message)
        self.assertIn("Entregar después de las 5 pm", message)

    def test_variant_facets_keep_measure_labels_together(self):
        variants = [
            SimpleNamespace(
                name="Doble - 1.40 x 1.90",
                attributes={"Medida": "Doble", "Color": "Rojo"},
            ),
            SimpleNamespace(
                name="Sencilla - 1.00 x 1.90",
                attributes={"medida": "Sencilla - 1.00 x 1.90", "color": "Azul"},
            ),
        ]

        sizes, colors = _extract_variant_facets(variants)

        self.assertEqual(sizes, ["Doble - 1.40 x 1.90", "Sencilla - 1.00 x 1.90"])
        self.assertEqual(colors, ["Rojo", "Azul"])

    def test_variant_facets_infer_size_and_color_from_slash_names(self):
        variants = [
            SimpleNamespace(name="Rojo / XL", attributes={}),
            SimpleNamespace(name="Azul / M", attributes={}),
        ]

        sizes, colors = _extract_variant_facets(variants)

        self.assertEqual(sizes, ["XL", "M"])
        self.assertEqual(colors, ["Rojo", "Azul"])

    def test_variant_facets_preserve_decimal_comma_measure_attributes(self):
        variants = [
            SimpleNamespace(
                name="0,40 X 0,70 Aprox.",
                attributes={"Color": "Verde", "Medidas": "0,40 X 0,70 Aprox."},
            ),
        ]

        sizes, colors = _extract_variant_facets(variants)

        self.assertEqual(sizes, ["0,40 X 0,70 Aprox."])
        self.assertEqual(colors, ["Verde"])

    def test_available_variant_facets_exclude_out_of_stock_size_and_color(self):
        product_id = uuid4()
        available_size = SimpleNamespace(
            id=uuid4(), name="Azul / 1.90", attributes={"Color": "Azul", "Medida": "1.90"}
        )
        sold_out_size = SimpleNamespace(
            id=uuid4(), name="Rojo / 2.10", attributes={"Color": "Rojo", "Medida": "2.10"}
        )
        product = SimpleNamespace(
            id=product_id,
            track_inventory=True,
            variants=[available_size, sold_out_size],
        )

        sizes, colors = _available_variant_facets(
            product,
            {available_size.id: 3, sold_out_size.id: 0},
        )

        self.assertEqual(sizes, ["1.90"])
        self.assertEqual(colors, ["Azul"])

    def test_untracked_product_keeps_all_defined_variant_facets(self):
        product = SimpleNamespace(
            id=uuid4(),
            track_inventory=False,
            variants=[
                SimpleNamespace(id=uuid4(), name="Azul / 1.90", attributes={"Color": "Azul", "Medida": "1.90"}),
                SimpleNamespace(id=uuid4(), name="Rojo / 2.10", attributes={"Color": "Rojo", "Medida": "2.10"}),
            ],
        )

        sizes, colors = _available_variant_facets(product, {})

        self.assertEqual(sizes, ["1.90", "2.10"])
        self.assertEqual(colors, ["Azul", "Rojo"])

    def test_public_shipping_config_serializes_orm_rows(self):
        destination = SimpleNamespace(
            id=uuid4(),
            country_code="CO",
            state_code="76",
            state_name="Valle del Cauca",
            city_code="76001",
            city_name="Cali",
            destination_type="city",
        )
        method = SimpleNamespace(
            id=uuid4(),
            code="standard",
            name="Entrega estándar",
            description="Entrega nacional",
            method_type="delivery",
            sort_order=0,
            estimate_min_days=2,
            estimate_max_days=5,
        )

        serialized_destination = PublicShippingDestination.model_validate(destination)
        serialized_method = PublicShippingMethod.model_validate(method)

        self.assertEqual(serialized_destination.city_name, "Cali")
        self.assertEqual(serialized_method.code, "standard")

    def test_checkout_requires_a_valid_customer_email(self):
        valid = PublicCheckoutCustomer(full_name="Cliente de prueba", email="cliente@example.com")
        self.assertEqual(str(valid.email), "cliente@example.com")

        with self.assertRaises(ValidationError):
            PublicCheckoutCustomer(full_name="Cliente de prueba", email="correo-invalido")

    def test_public_product_exposes_inventory_availability(self):
        product = PublicProduct(
            id=uuid4(),
            product_id=uuid4(),
            slug="producto-prueba",
            title="Producto de prueba",
            price=25000,
            base_price=25000,
            in_stock=False,
            stock_quantity=0,
        )

        self.assertFalse(product.in_stock)
        self.assertEqual(product.stock_quantity, 0)

    def test_public_catalog_hides_tracked_products_without_stock(self):
        product_id = uuid4()
        product = SimpleNamespace(id=product_id, track_inventory=True)

        self.assertFalse(_public_product_has_available_stock(product, {}))
        self.assertFalse(
            _public_product_has_available_stock(
                product,
                {(product_id, None): 0.0},
            )
        )
        self.assertTrue(
            _public_product_has_available_stock(
                product,
                {(product_id, None): 1.0},
            )
        )

    def test_public_catalog_keeps_non_inventory_products_available(self):
        product = SimpleNamespace(id=uuid4(), track_inventory=False)
        self.assertTrue(_public_product_has_available_stock(product, {}))

    def test_public_catalog_uses_storefront_publishing_overrides(self):
        product = SimpleNamespace(
            id=uuid4(),
            name="Internal name",
            description="Internal description",
            price=100.0,
            product_type="STORABLE",
            image_url=None,
            images=[],
            variants=[],
            track_inventory=False,
            category=None,
            brand=None,
        )
        published = SimpleNamespace(
            id=uuid4(),
            product=product,
            custom_title="Public name",
            custom_description="Public description",
            price_override=75.0,
            compare_at_price=100.0,
            slug="public-name",
            is_featured=True,
            show_stock=True,
        )

        serialized = _serialize_public_product(published, product)

        self.assertEqual(serialized.title, "Public name")
        self.assertEqual(serialized.description, "Public description")
        self.assertEqual(serialized.price, 75.0)
        self.assertEqual(serialized.base_price, 100.0)
        self.assertEqual(serialized.compare_at_price, 100.0)

    def test_checkout_adjustments_are_not_trusted_from_the_browser(self):
        storefront = SimpleNamespace(
            id=uuid4(),
            company_id=uuid4(),
            checkout_settings={},
        )
        payload = PublicCheckoutPreviewRequest(items=[])
        self.assertEqual(
            asyncio.run(_resolve_public_checkout_adjustments(None, storefront, payload, 0)),
            (0.0, 0.0),
        )

        with self.assertRaisesRegex(HTTPException, "configuradas de la tienda"):
            asyncio.run(
                _resolve_public_checkout_adjustments(
                    None,
                    storefront,
                    PublicCheckoutPreviewRequest(items=[], discount_amount=10),
                    0,
                )
            )

    def test_payment_intent_requires_a_server_created_order(self):
        with self.assertRaises(ValidationError):
            PublicPaymentIntentRequest(provider="wompi")

    def test_only_operational_payment_providers_can_be_enabled(self):
        self.assertEqual(_validate_payment_gateway_provider("WOMPI"), "wompi")
        self.assertEqual(_validate_payment_gateway_provider("MercadoPago"), "mercadopago")
        self.assertEqual(_validate_payment_gateway_provider("whatsapp"), "whatsapp")
        with self.assertRaisesRegex(HTTPException, "Unsupported payment provider"):
            _validate_payment_gateway_provider("paypal")

    def test_addi_checkout_requires_the_minimum_cop_amount(self):
        _validate_addi_checkout_amount("COP", 50000)
        with self.assertRaises(HTTPException):
            _validate_addi_checkout_amount("COP", float("nan"))

        with self.assertRaisesRegex(HTTPException, "monto mínimo"):
            _validate_addi_checkout_amount("COP", 49999)

        with self.assertRaisesRegex(HTTPException, "only supports COP"):
            _validate_addi_checkout_amount("USD", 100000)

    def test_paid_checkout_confirmation_is_idempotent_after_fulfillment_begins(self):
        sale = SimpleNamespace(status=SaleStatus.PICKING)
        self.assertTrue(asyncio.run(_reserve_storefront_sale(None, sale)))

    def test_paid_checkout_reserves_available_stock_and_records_an_audit_event(self):
        product_id = uuid4()
        inventory = SimpleNamespace(quantity=10.0, reserved_quantity=3.0, average_cost=42.0)
        created_movements = []

        class Result:
            def scalars(self):
                return self

            def first(self):
                return inventory

        class Database:
            async def execute(self, _statement):
                return Result()

            def add(self, entity):
                created_movements.append(entity)

        sale = SimpleNamespace(
            id=uuid4(),
            status=SaleStatus.DRAFT,
            branch_id=uuid4(),
            warehouse_id=uuid4(),
            user_id=uuid4(),
            company_id=uuid4(),
            items=[
                SimpleNamespace(
                    product_id=product_id,
                    quantity=2.0,
                    product=SimpleNamespace(track_inventory=True),
                )
            ],
        )

        self.assertTrue(asyncio.run(_reserve_storefront_sale(Database(), sale)))
        self.assertEqual(sale.status, SaleStatus.CONFIRMED)
        self.assertEqual(inventory.reserved_quantity, 5.0)
        inventory_movements = [
            entity for entity in created_movements
            if isinstance(entity, InventoryMovement)
        ]
        self.assertEqual(len(inventory_movements), 1)
        self.assertEqual(inventory_movements[0].type, MovementType.RESERVE)
        self.assertEqual(inventory_movements[0].quantity, 0.0)
        self.assertEqual(inventory_movements[0].new_stock, 10.0)

    def test_cancelled_checkout_releases_reserved_stock_and_records_an_audit_event(self):
        product_id = uuid4()
        inventory = SimpleNamespace(quantity=1.0, reserved_quantity=1.0, average_cost=42.0)
        created_movements = []

        class Result:
            def scalars(self):
                return self

            def first(self):
                return inventory

        class Database:
            async def execute(self, _statement):
                return Result()

            def add(self, entity):
                created_movements.append(entity)

        sale = SimpleNamespace(
            id=uuid4(),
            status=SaleStatus.CONFIRMED,
            branch_id=uuid4(),
            warehouse_id=uuid4(),
            user_id=uuid4(),
            company_id=uuid4(),
            items=[
                SimpleNamespace(
                    product_id=product_id,
                    quantity=1.0,
                    product=SimpleNamespace(track_inventory=True),
                )
            ],
        )

        self.assertTrue(asyncio.run(_cancel_storefront_sale_and_release_reservation(Database(), sale)))
        self.assertEqual(sale.status, SaleStatus.CANCELLED)
        self.assertEqual(inventory.reserved_quantity, 0.0)
        inventory_movements = [
            entity for entity in created_movements
            if isinstance(entity, InventoryMovement)
        ]
        self.assertEqual(len(inventory_movements), 1)
        self.assertEqual(inventory_movements[0].type, MovementType.RELEASE)

    def test_wompi_event_signature_uses_declared_dynamic_properties(self):
        event = {
            "data": {"transaction": {
                "id": "1234-1610641025-49201",
                "status": "APPROVED",
                "amount_in_cents": 4490000,
            }},
            "signature": {
                "properties": [
                    "transaction.id",
                    "transaction.status",
                    "transaction.amount_in_cents",
                ],
            },
            "timestamp": 1530291411,
        }
        secret = "prod_events_OcHnIzeBl5socpwByQ4hA52Em3USQ93Z"
        checksum = hashlib.sha256(
            "1234-1610641025-49201APPROVED44900001530291411".encode("utf-8") + secret.encode("utf-8")
        ).hexdigest()
        self.assertTrue(_has_valid_wompi_event_signature(event, secret, checksum))
        self.assertFalse(_has_valid_wompi_event_signature(event, secret, "not-valid"))
        self.assertFalse(_has_valid_wompi_event_signature(event, secret, "firma inválida"))

    def test_payu_confirmation_signature_uses_the_provider_amount_format(self):
        payload = {
            "merchant_id": "508029",
            "reference_sale": "LUMEFY-0f66c4eb-71c3-44ee-9fc5-2970880a3994",
            "value": "150.00",
            "currency": "COP",
            "state_pol": "4",
        }
        api_key = "payu-api-key"
        raw = "payu-api-key~508029~LUMEFY-0f66c4eb-71c3-44ee-9fc5-2970880a3994~150.0~COP~4"
        payload["sign"] = hashlib.md5(raw.encode("utf-8")).hexdigest()
        self.assertEqual(_format_payu_confirmation_amount("150.00"), "150.0")
        self.assertTrue(_has_valid_payu_confirmation_signature(payload, api_key))
        payload["sign"] = "invalid"
        self.assertFalse(_has_valid_payu_confirmation_signature(payload, api_key))
        for amount in ("NaN", "Infinity", "-1", "invalid"):
            payload["value"] = amount
            self.assertFalse(_has_valid_payu_confirmation_signature(payload, api_key))

    def test_mercadopago_webhook_signature_uses_payment_request_and_timestamp(self):
        payload = {"data": {"id": "123456789"}}
        secret = "mercadopago-webhook-secret"
        request_id = "request-42"
        timestamp = "1700000000"
        manifest = f"id:123456789;request-id:{request_id};ts:{timestamp};"
        signature = hmac.new(secret.encode("utf-8"), manifest.encode("utf-8"), hashlib.sha256).hexdigest()
        self.assertTrue(
            _has_valid_mercadopago_webhook_signature(
                payload,
                f"ts={timestamp},v1={signature}",
                request_id,
                secret,
            )
        )
        self.assertFalse(
            _has_valid_mercadopago_webhook_signature(payload, f"ts={timestamp},v1=invalid", request_id, secret)
        )
        self.assertFalse(
            _has_valid_mercadopago_webhook_signature(payload, f"ts={timestamp},v1=á", request_id, secret)
        )

    def test_addi_callback_requires_the_configured_basic_auth_credentials(self):
        import base64

        authorization = "Basic " + base64.b64encode(b"addi-callback:callback-password").decode("ascii")
        self.assertTrue(_has_valid_basic_auth(authorization, "addi-callback", "callback-password"))
        self.assertFalse(_has_valid_basic_auth(authorization, "addi-callback", "wrong-password"))
        self.assertFalse(_has_valid_basic_auth("Basic á", "addi-callback", "callback-password"))


if __name__ == "__main__":
    unittest.main()
