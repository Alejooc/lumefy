import unittest
import base64
import hashlib
import hmac
import os
import tempfile
import uuid
from io import BytesIO
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch
from urllib.parse import parse_qs, urlsplit

from pydantic import ValidationError
from PIL import Image

from app.schemas.integration import IntegrationInventoryScheduleUpdate, IntegrationSyncRunOut
from app.services.integration_service import (
    _asset_url,
    _cache_provider_asset,
    _fetch_entity,
    _fetch_inventory,
    _incremental_request_url,
    IntegrationRequestError,
    _mapped,
    _attribute_key_names,
    _attribute_cleanup_keys,
    _collect_product_attributes,
    _collect_variant_attributes,
    _normalize_catalog_rows,
    _remove_attribute_keys,
    preflight_source,
    _suggest_mapping_from_sample,
    _sync_brand,
    _sync_product_images,
    _sync_inventory,
    _sync_supplier,
    _sync_unit_of_measure,
    repair_external_integration_images,
    verify_webhook_event,
)
from app.services.integration_sync_queue import configuration_fingerprint


class IntegrationReviewedConfigurationGuardTests(unittest.IsolatedAsyncioTestCase):
    async def test_cancelled_app_connection_cannot_start_a_queued_run(self):
        from app.services.integration_service import execute_sync_run

        source = SimpleNamespace(id=uuid.uuid4(), is_active=False)
        run = SimpleNamespace(
            id=uuid.uuid4(), source_id=source.id, status="QUEUED", details={},
            finished_at=None, error_message=None,
        )
        db = SimpleNamespace(get=AsyncMock(return_value=source), commit=AsyncMock())

        result = await execute_sync_run(db, run)

        self.assertIs(result, run)
        self.assertEqual(run.status, "CANCELLED")
        self.assertEqual(run.details["progress"]["stage"], "CANCELLED")
        db.commit.assert_awaited_once()

    async def test_queued_run_fails_if_connection_mapping_changes_before_execution(self):
        from app.services.integration_service import execute_sync_run

        source_id = uuid.uuid4()
        reviewed_configuration = {"field_map": {"product.name": "title"}}
        source = SimpleNamespace(id=source_id, configuration={"field_map": {"product.name": "label"}})
        run = SimpleNamespace(
            id=uuid.uuid4(), source_id=source_id,
            details={"configuration_fingerprint": configuration_fingerprint(reviewed_configuration)},
        )
        db = SimpleNamespace(
            get=AsyncMock(side_effect=[source, run, source]),
            rollback=AsyncMock(), commit=AsyncMock(),
        )

        with patch("app.services.integration_service.fail_sync_run") as fail_run:
            result = await execute_sync_run(db, run)

        self.assertIs(result, run)
        fail_run.assert_called_once()
        self.assertIn("configuración cambió", str(fail_run.call_args.args[2]))
        db.commit.assert_awaited_once()


class IntegrationScheduleSchemaTests(unittest.TestCase):
    def test_automatic_schedule_requires_a_valid_interval(self):
        with self.assertRaises(ValidationError):
            IntegrationInventoryScheduleUpdate(mode="AUTOMATIC", interval_minutes=None)
        with self.assertRaises(ValidationError):
            IntegrationInventoryScheduleUpdate(mode="AUTOMATIC", interval_minutes=1)

        schedule = IntegrationInventoryScheduleUpdate(mode="AUTOMATIC", interval_minutes=15)

        self.assertEqual(schedule.interval_minutes, 15)

    def test_manual_schedule_discards_an_interval(self):
        schedule = IntegrationInventoryScheduleUpdate(mode="MANUAL", interval_minutes=30)

        self.assertIsNone(schedule.interval_minutes)


class IntegrationProviderShapeTests(unittest.TestCase):
    def test_flat_catalog_exposes_generated_variant_attributes_and_late_props(self):
        source = SimpleNamespace(configuration={"catalog_transform": {
            "mode": "flat_variants", "parent_path": "item", "variant_attribute_paths": ["color", "size"],
        }})
        rows = _normalize_catalog_rows(source, [
            {"item": "A", "sku": "1", "name": "Producto A", "size": "1.90"},
            {"item": "B", "sku": "2", "size": "1.60", "color": "Azul",
             "props": [{"property": "Material", "value": "Lino"}]},
        ])
        result = _suggest_mapping_from_sample(rows[0], rows)
        self.assertEqual(result["mapping"]["product.attributes.props"], "props[]")
        self.assertEqual(result["mapping"]["variant.attributes"], "variants[].attributes")
        suggestions = {item["canonical"]: item for item in result["suggestions"]}
        self.assertEqual(suggestions["product.name"]["source_example"], "Producto A")
        self.assertIn("product.name: Producto A", suggestions["product.name"]["result_example"])
        self.assertIsNotNone(suggestions["variant.attributes"]["source_example"])
        self.assertEqual(_collect_variant_attributes(
            rows[1]["variants"][0], result["mapping"], "variants[]", {"variant.attributes": ["size"]}
        ), {"size": "1.60"})

    def test_attribute_mapping_detects_individual_keys_in_product_and_variant_arrays(self):
        sample = {
            "id": "p-1",
            "name": "Juego de sábanas",
            "specs": [{"spec": "Material", "value": "Algodón"}],
            "props": [{"property": "Color", "value": "Blanco"}, {"property": "Estilo", "value": "Liso"}],
            "variants": [{
                "id": "v-1",
                "sku": "SKU-1",
                "attributes": [{"name": "Color", "value": "Blanco"}, {"name": "Medida", "value": "1.90"}],
            }],
        }

        suggestion = _suggest_mapping_from_sample(sample)
        suggestions = {item["canonical"]: item for item in suggestion["suggestions"]}

        self.assertEqual(suggestions["product.attributes.specs"]["attribute_keys"], ["Material"])
        self.assertEqual(suggestions["product.attributes.props"]["attribute_keys"], ["Color", "Estilo"])
        self.assertEqual(suggestions["variant.attributes"]["attribute_keys"], ["Color", "Medida"])

    def test_attribute_selection_excludes_only_unchecked_product_and_variant_keys(self):
        product = {
            "props": [{"property": "Color", "value": "Blanco"}, {"property": "Estilo", "value": "Liso"}],
        }
        variant = {
            "attributes": [{"name": "Color", "value": "Blanco"}, {"name": "Medida", "value": "1.90"}],
        }
        mapping = {"product.attributes.props": "props[]", "variant.attributes": "variants[].attributes[]"}

        self.assertEqual(
            _collect_product_attributes(product, mapping, {"product.attributes.props": ["Estilo"]}),
            {"Estilo": "Liso"},
        )
        self.assertEqual(
            _collect_variant_attributes(variant, mapping, "variants[]", {"variant.attributes": ["Medida"]}),
            {"Medida": "1.90"},
        )

    def test_attribute_keys_include_entries_without_values_for_stale_value_cleanup(self):
        self.assertEqual(_attribute_key_names([{"spec": "Color", "value": ""}]), ["Color"])

    def test_stale_attribute_cleanup_matches_keys_without_case_sensitivity(self):
        self.assertEqual(
            _remove_attribute_keys({"color": "Blanco", "Material": "Algodón"}, {"Color"}),
            {"Material": "Algodón"},
        )

    def test_unselected_attribute_keys_are_scheduled_for_product_and_variant_cleanup(self):
        product_keys, variant_keys = _attribute_cleanup_keys(
            {
                "product.attributes.props": ["Color", "Material"],
                "variant.attributes": ["Color", "Size"],
            },
            {
                "product.attributes.props": ["Material"],
                "variant.attributes": ["Size"],
            },
            {
                "product.attributes.props": "props[]",
                "variant.attributes": "variants[].attributes[]",
            },
        )

        self.assertEqual(product_keys, {"Color"})
        self.assertEqual(variant_keys, {"Color"})

    def test_webhook_verification_classifies_event_and_sync_type(self):
        body = b'{"id":"evt-123","type":"product.updated"}'
        secret = "provider-webhook-secret"
        signature = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        source = SimpleNamespace(
            credentials={"webhook_secret": secret},
            configuration={
                "webhook": {
                    "enabled": True,
                    "sync_by_event": {"product.updated": "CATALOG"},
                }
            },
        )

        details = verify_webhook_event(
            source,
            body,
            {"X-Webhook-Signature": f"sha256={signature}"},
        )

        self.assertEqual(details["event_key"], "evt-123")
        self.assertEqual(details["event_type"], "product.updated")
        self.assertEqual(details["sync_type"], "CATALOG")

    def test_webhook_rejects_invalid_signature_and_stale_timestamp(self):
        body = b'{"id":"evt-123","type":"inventory.updated"}'
        source = SimpleNamespace(
            credentials={"webhook_secret": "provider-webhook-secret"},
            configuration={
                "webhook": {
                    "enabled": True,
                    "timestamp_header": "X-Webhook-Timestamp",
                    "timestamp_tolerance_seconds": 60,
                }
            },
        )

        with self.assertRaises(IntegrationRequestError):
            verify_webhook_event(
                source,
                body,
                {"X-Webhook-Signature": "sha256=invalid", "X-Webhook-Timestamp": "1"},
            )

    def test_webhook_without_event_id_uses_payload_hash_key(self):
        body = b'{"type":"inventory.updated","stock":2}'
        secret = "provider-webhook-secret"
        signature = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
        source = SimpleNamespace(
            credentials={"webhook_secret": secret},
            configuration={"webhook": {"enabled": True}},
        )

        details = verify_webhook_event(source, body, {"X-Webhook-Signature": signature})

        self.assertTrue(details["event_key"].startswith("sha256:"))
        self.assertEqual(details["sync_type"], "INVENTORY")

    def test_webhook_base64_signature_is_case_sensitive_and_timestamp_is_finite(self):
        body = b'{"id":"event","type":"product.updated"}'
        secret = "provider-webhook-secret"
        signature = base64.b64encode(hmac.new(secret.encode(), body, hashlib.sha256).digest()).decode()
        source = SimpleNamespace(
            credentials={"webhook_secret": secret},
            configuration={"webhook": {"enabled": True, "signature_encoding": "base64",
                                       "timestamp_header": "X-Webhook-Timestamp"}},
        )
        import time
        headers = {"X-Webhook-Signature": signature, "X-Webhook-Timestamp": str(time.time())}
        self.assertEqual(verify_webhook_event(source, body, headers)["event_id"], "event")
        changed = next(i for i, char in enumerate(signature) if char.isalpha())
        headers["X-Webhook-Signature"] = signature[:changed] + signature[changed].swapcase() + signature[changed + 1:]
        with self.assertRaises(IntegrationRequestError):
            verify_webhook_event(source, body, headers)
        headers["X-Webhook-Signature"] = signature
        for timestamp in ("nan", "inf", "-inf"):
            headers["X-Webhook-Timestamp"] = timestamp
            with self.assertRaises(IntegrationRequestError):
                verify_webhook_event(source, body, headers)

    def test_asset_base_url_keeps_the_provider_relative_path(self):
        source = SimpleNamespace(
            base_url="https://api.proveedor.test/api/external",
            configuration={"asset_base_url": "https://cdn.proveedor.test/media/"},
        )

        self.assertEqual(
            _asset_url(source, "products/12529/9_b4.jpg"),
            "https://cdn.proveedor.test/media/products/12529/9_b4.jpg",
        )
        self.assertEqual(
            _asset_url(source, "products/photo.jpg?size=large#hero"),
            "https://cdn.proveedor.test/media/products/photo.jpg?size=large#hero",
        )
        self.assertEqual(_asset_url(source, "https://images.test/photo.jpg"), "https://images.test/photo.jpg")
        self.assertIsNone(_asset_url(source, None))

    def test_catalog_accepts_provider_product_id_and_product_name_fields(self):
        item = {
            "product_id": "10536",
            "product_name": "JUEGO DE SABANAS UNICOLOR",
            "sku": "THO12306",
        }
        mapping = {"product.external_id": "id", "product.name": "name"}

        external_id = _mapped(item, mapping, "product.external_id", "id", "external_id", "uuid", "product_id")
        name = _mapped(item, mapping, "product.name", "name", "title", "product_name")

        self.assertEqual(external_id, "10536")
        self.assertEqual(name, "JUEGO DE SABANAS UNICOLOR")

    def test_mapping_suggests_brand_and_product_physical_fields(self):
        suggestion = _suggest_mapping_from_sample(
            {
                "product_id": "10536",
                "product_name": "JUEGO DE SABANAS",
                "marca": "Ovejero",
                "peso": "0.8",
                "volumen": "2.5",
                "iva": "19",
                "unidad": "Unidad",
            }
        )

        mapping = suggestion["mapping"]
        self.assertEqual(mapping["product.brand.name"], "marca")
        self.assertEqual(mapping["product.weight"], "peso")
        self.assertEqual(mapping["product.volume"], "volumen")
        self.assertEqual(mapping["product.tax_rate"], "iva")
        self.assertEqual(mapping["product.unit.name"], "unidad")


class IntegrationImageSyncTests(unittest.IsolatedAsyncioTestCase):
    async def test_provider_image_is_cached_on_vps_and_reused(self):
        source = SimpleNamespace(id=uuid.uuid4())
        image_buffer = BytesIO()
        Image.new("RGBA", (1, 1), (255, 255, 255, 255)).save(image_buffer, format="PNG")
        image_body = image_buffer.getvalue()
        with tempfile.TemporaryDirectory() as directory, patch.dict(
            os.environ, {"INTEGRATION_ASSET_DIR": directory}
        ), patch(
            "app.services.integration_service.request_asset",
            new=AsyncMock(return_value=("image/png", image_body)),
        ) as request_asset_mock:
            first_url = await _cache_provider_asset(source, "https://provider.example/products/1/a.png")
            second_url = await _cache_provider_asset(source, "https://provider.example/products/1/a.png")

            self.assertEqual(first_url, second_url)
            self.assertTrue(first_url.startswith("/static/uploads/integrations/"))
            request_asset_mock.assert_awaited_once()
            cached_files = list((Path(directory) / str(source.id)).glob("*.png"))
            self.assertEqual(len(cached_files), 1)

    async def test_catalog_images_reconcile_duplicates_and_stale_rows(self):
        product_id = uuid.uuid4()
        source = SimpleNamespace(
            base_url="https://provider.example/api",
            configuration={"asset_base_url": "https://cdn.example/media"},
        )
        product = SimpleNamespace(id=product_id, image_url=None)
        current = SimpleNamespace(id=uuid.uuid4(), product_id=product_id, image_url="https://old.example/a.jpg", order=0)
        stale = SimpleNamespace(id=uuid.uuid4(), product_id=product_id, image_url="https://old.example/stale.jpg", order=2)
        result = Mock()
        result.scalars.return_value.all.return_value = [current, stale]
        db = SimpleNamespace(execute=AsyncMock(return_value=result), add=Mock(), delete=AsyncMock())

        with patch(
            "app.services.integration_service._cache_provider_asset",
            new=AsyncMock(
                side_effect=[
                    "/static/uploads/integrations/source/a.jpg",
                    "/static/uploads/integrations/source/b.jpg",
                ]
            ),
        ):
            await _sync_product_images(
                db,
                source,
                product,
                {"images": ["products/1/a.jpg", "products/1/b.jpg", "products/1/b.jpg"]},
                {"product.images": "images[]"},
            )

        self.assertEqual(product.image_url, "/static/uploads/integrations/source/a.jpg")
        self.assertEqual(current.image_url, "/static/uploads/integrations/source/a.jpg")
        self.assertEqual(current.order, 0)
        self.assertEqual(db.add.call_count, 1)
        created = db.add.call_args.args[0]
        self.assertEqual(created.image_url, "/static/uploads/integrations/source/b.jpg")
        db.delete.assert_awaited_once_with(stale)

    async def test_catalog_images_do_not_keep_provider_url_when_cache_fails(self):
        product_id = uuid.uuid4()
        source = SimpleNamespace(
            base_url="https://provider.example/api",
            configuration={"asset_base_url": "https://cdn.example/media"},
        )
        product = SimpleNamespace(id=product_id, image_url=None)
        result = Mock()
        result.scalars.return_value.all.return_value = []
        db = SimpleNamespace(execute=AsyncMock(return_value=result), add=Mock(), delete=AsyncMock())

        with patch(
            "app.services.integration_service._cache_provider_asset",
            new=AsyncMock(return_value=None),
        ):
            await _sync_product_images(
                db,
                source,
                product,
                {"images": [{"url": "products/1/a.jpg", "order": "1"}]},
                {"product.images": "images[]"},
            )

        self.assertIsNone(product.image_url)
        db.add.assert_not_called()

    async def test_primary_image_without_gallery_is_cached_locally(self):
        product_id = uuid.uuid4()
        source = SimpleNamespace(
            base_url="https://provider.example/api",
            configuration={"asset_base_url": "https://cdn.example/media"},
        )
        product = SimpleNamespace(id=product_id, image_url=None)
        result = Mock()
        result.scalars.return_value.all.return_value = []
        db = SimpleNamespace(execute=AsyncMock(return_value=result), add=Mock(), delete=AsyncMock())

        with patch(
            "app.services.integration_service._cache_provider_asset",
            new=AsyncMock(return_value="/static/uploads/integrations/source/primary.jpg"),
        ):
            await _sync_product_images(
                db,
                source,
                product,
                {},
                {},
                primary_image_url="https://cdn.example/media/products/1/a.jpg",
            )

        self.assertEqual(product.image_url, "/static/uploads/integrations/source/primary.jpg")
        self.assertEqual(db.add.call_count, 1)
        created = db.add.call_args.args[0]
        self.assertEqual(created.image_url, "/static/uploads/integrations/source/primary.jpg")

    async def test_legacy_external_images_are_repaired_or_removed(self):
        company_id = uuid.uuid4()
        source = SimpleNamespace(
            id=uuid.uuid4(),
            company_id=company_id,
            base_url="https://provider.example/api",
            configuration={"asset_base_url": "https://cdn.example/media"},
        )
        product = SimpleNamespace(
            id=uuid.uuid4(),
            company_id=company_id,
            is_active=True,
            image_url="https://cdn.example/media/products/1/a.jpg",
            attributes={},
        )
        image = SimpleNamespace(
            id=uuid.uuid4(),
            product_id=product.id,
            image_url="https://cdn.example/media/products/1/a.jpg",
            order=0,
        )
        linked_result = Mock()
        linked_result.all.return_value = [(SimpleNamespace(), source, product)]
        image_result = Mock()
        image_result.scalars.return_value.all.return_value = [image]
        db = SimpleNamespace(
            execute=AsyncMock(side_effect=[linked_result, image_result]),
            delete=AsyncMock(),
        )

        with patch(
            "app.services.integration_service._cache_provider_asset",
            new=AsyncMock(return_value="/static/uploads/integrations/source/a.jpg"),
        ):
            stats = await repair_external_integration_images(db)

        self.assertEqual(product.image_url, "/static/uploads/integrations/source/a.jpg")
        self.assertEqual(image.image_url, "/static/uploads/integrations/source/a.jpg")
        self.assertEqual(stats["products_changed"], 1)
        self.assertEqual(stats["assets_removed"], 0)
        db.delete.assert_not_awaited()

    async def test_repair_recovers_urls_saved_for_retry_after_visible_reference_removed(self):
        company_id = uuid.uuid4()
        source = SimpleNamespace(
            id=uuid.uuid4(),
            company_id=company_id,
            base_url="https://provider.example/api",
            configuration={"asset_base_url": "https://cdn.example/media"},
        )
        product = SimpleNamespace(
            id=uuid.uuid4(),
            company_id=company_id,
            is_active=True,
            image_url=None,
            attributes={
                "external_image_urls": [
                    "https://cdn.example/media/products/1/a.jpg",
                    "https://cdn.example/media/products/1/b.jpg",
                ]
            },
        )
        linked_result = Mock()
        linked_result.all.return_value = [(SimpleNamespace(), source, product)]
        image_result = Mock()
        image_result.scalars.return_value.all.return_value = []
        db = SimpleNamespace(
            execute=AsyncMock(side_effect=[linked_result, image_result]),
            add=Mock(),
            delete=AsyncMock(),
        )

        with patch(
            "app.services.integration_service._cache_provider_asset",
            new=AsyncMock(
                side_effect=[
                    "/static/uploads/integrations/source/a.jpg",
                    "/static/uploads/integrations/source/b.jpg",
                ]
            ),
        ):
            stats = await repair_external_integration_images(db)

        self.assertEqual(product.image_url, "/static/uploads/integrations/source/a.jpg")
        self.assertEqual(db.add.call_count, 2)
        self.assertEqual(stats["assets_repaired"], 2)
        self.assertEqual(stats["assets_pending"], 0)


class IntegrationSupplierHomologationTests(unittest.IsolatedAsyncioTestCase):
    async def test_reuses_supplier_by_external_id(self):
        company_id = uuid.uuid4()
        source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, provider_key="eleganthome")
        supplier = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, external_id="105", name="Proveedor")
        result = Mock()
        result.scalars.return_value.first.return_value = supplier
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), execute=AsyncMock(return_value=result), add=Mock(), flush=AsyncMock())

        resolved = await _sync_supplier(db, source, "105", "Proveedor actualizado")

        self.assertIs(resolved, supplier)
        db.add.assert_called_once()
        db.flush.assert_not_awaited()

    async def test_creates_supplier_when_external_id_and_name_are_new(self):
        company_id = uuid.uuid4()
        source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, provider_key="eleganthome")
        result = Mock()
        result.scalars.return_value.first.return_value = None
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), execute=AsyncMock(return_value=result), add=Mock(), flush=AsyncMock())

        resolved = await _sync_supplier(db, source, "105", "Proveedor nuevo")

        self.assertEqual(resolved.external_id, "105")
        self.assertEqual(resolved.name, "Proveedor nuevo")
        self.assertEqual(db.add.call_count, 2)
        db.flush.assert_awaited_once()

    async def test_reuses_brand_by_normalized_name(self):
        company_id = uuid.uuid4()
        source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
        brand = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, name="Ovejero", is_active=True)
        result = Mock()
        result.scalars.return_value.first.return_value = brand
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), execute=AsyncMock(return_value=result), add=Mock(), flush=AsyncMock())

        resolved = await _sync_brand(db, source, "105", "  ovejero ")

        self.assertIsNot(resolved, brand)
        self.assertEqual(resolved.name, "ovejero")
        self.assertEqual(db.add.call_count, 2)
        db.flush.assert_awaited_once()

    async def test_creates_brand_when_provider_brand_is_new(self):
        company_id = uuid.uuid4()
        source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
        result = Mock()
        result.scalars.return_value.first.return_value = None
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), execute=AsyncMock(return_value=result), add=Mock(), flush=AsyncMock())

        resolved = await _sync_brand(db, source, {"id": "105"}, {"name": "Ovejero"})

        self.assertEqual(resolved.name, "Ovejero")
        self.assertEqual(resolved.company_id, company_id)
        self.assertEqual(db.add.call_count, 2)
        db.flush.assert_awaited_once()

    async def test_creates_unit_when_provider_unit_is_new(self):
        company_id = uuid.uuid4()
        source = SimpleNamespace(company_id=company_id)
        result = Mock()
        result.scalars.return_value.first.return_value = None
        db = SimpleNamespace(execute=AsyncMock(return_value=result), add=Mock(), flush=AsyncMock())

        resolved = await _sync_unit_of_measure(db, source, {"name": "Unidad"})

        self.assertEqual(resolved.name, "Unidad")
        self.assertEqual(resolved.abbreviation, "Unidad")
        db.add.assert_called_once_with(resolved)
        db.flush.assert_awaited_once()

    def test_queued_run_can_be_serialized_without_a_start_time(self):
        now = datetime.utcnow()
        run = IntegrationSyncRunOut(
            id=uuid.uuid4(),
            source_id=uuid.uuid4(),
            sync_type="INVENTORY",
            trigger_type="MANUAL",
            status="QUEUED",
            queued_at=now,
            started_at=None,
            finished_at=None,
            products_processed=0,
            products_created=0,
            products_updated=0,
            inventory_processed=0,
            inventory_updated=0,
            items_failed=0,
            details={},
            error_message=None,
            created_at=now,
        )

        self.assertEqual(run.status, "QUEUED")
        self.assertIsNone(run.started_at)


class IntegrationInventoryIdempotencyTests(unittest.IsolatedAsyncioTestCase):
    async def test_repeated_payload_identity_creates_one_inventory_row(self):
        company_id = uuid.uuid4()
        product = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
        branch = SimpleNamespace(id=uuid.uuid4())
        warehouse = SimpleNamespace(id=uuid.uuid4())
        source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, configuration={})
        run = SimpleNamespace(inventory_processed=0, inventory_updated=0, items_failed=0, details={})
        query_result = Mock()
        query_result.scalars.return_value.first.return_value = None
        db = SimpleNamespace(
            execute=AsyncMock(return_value=query_result),
            add=Mock(),
            flush=AsyncMock(),
        )

        with (
            patch("app.services.integration_service._fetch_entity", new=AsyncMock(return_value=[])),
            patch(
                "app.services.integration_service._resolve_inventory_location",
                new=AsyncMock(return_value=(branch, warehouse)),
            ),
        ):
            await _sync_inventory(
                db,
                source,
                run,
                embedded_inventory=[
                    {"product": product, "variant": None, "quantity": 7},
                    {"product": product, "variant": None, "quantity": -9},
                ],
            )

        # One inventory row plus an auditable adjustment for each snapshot
        # that changed the physical quantity.
        self.assertEqual(db.add.call_count, 3)
        db.flush.assert_awaited_once()
        created_inventory = next(
            call.args[0]
            for call in db.add.call_args_list
            if call.args[0].__class__.__name__ == "Inventory"
        )
        self.assertEqual(created_inventory.quantity, 0)
        self.assertEqual(run.inventory_processed, 2)
        self.assertEqual(run.inventory_updated, 2)

    async def test_provider_snapshot_cannot_drop_below_reserved_stock(self):
        company_id = uuid.uuid4()
        product = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
        branch = SimpleNamespace(id=uuid.uuid4())
        warehouse = SimpleNamespace(id=uuid.uuid4())
        existing_inventory = SimpleNamespace(quantity=2, reserved_quantity=5)
        source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, configuration={})
        run = SimpleNamespace(inventory_processed=0, inventory_updated=0, items_failed=0, details={})
        query_result = Mock()
        query_result.scalars.return_value.first.return_value = existing_inventory
        db = SimpleNamespace(
            execute=AsyncMock(return_value=query_result),
            add=Mock(),
            flush=AsyncMock(),
        )

        with (
            patch("app.services.integration_service._fetch_entity", new=AsyncMock(return_value=[])),
            patch(
                "app.services.integration_service._resolve_inventory_location",
                new=AsyncMock(return_value=(branch, warehouse)),
            ),
        ):
            await _sync_inventory(
                db,
                source,
                run,
                embedded_inventory=[{"product": product, "variant": None, "quantity": 2}],
            )

        self.assertEqual(run.items_failed, 1)
        self.assertEqual(run.inventory_updated, 0)
        self.assertEqual(run.details["error_counts"]["stock_below_reserved"], 1)
        self.assertEqual(existing_inventory.quantity, 2)


class IntegrationPreflightTests(unittest.IsolatedAsyncioTestCase):
    async def test_preflight_reports_catalog_and_batch_inventory_readiness(self):
        source = SimpleNamespace(
            id=uuid.uuid4(),
            company_id=uuid.uuid4(),
            source_type="REST",
            base_url="https://provider.example.com",
            auth_type="none",
            credentials={},
            configuration={
                "endpoints": {
                    "products": {"path": "/products", "data_path": "data"},
                    "inventory": {
                        "path": "/inventory",
                        "data_path": "data",
                        "batch": {"enabled": True, "query_param": "skus", "size": 100},
                    },
                }
            },
        )
        branch = SimpleNamespace(name="Principal")
        warehouse = SimpleNamespace(id=uuid.uuid4())
        linked_rows = Mock()
        linked_rows.scalars.return_value.all.return_value = ["product-1"]
        conflict_rows = Mock()
        conflict_rows.scalars.return_value.all.return_value = []
        sku_rows = Mock()
        sku_rows.scalars.return_value.first.return_value = "SKU-1"
        db = SimpleNamespace(execute=AsyncMock(side_effect=[linked_rows, conflict_rows, sku_rows]))
        preview = {
            "products": {
                "available": True,
                "received_count": 1,
                "mapped": [{"external_id": "product-1", "name": "Producto", "sku": "SKU-1"}],
            },
            "inventory": {
                "available": True,
                "received_count": 1,
                "mapped": [{"external_id": "product-1", "sku": "SKU-1", "quantity": 4}],
            },
            "errors": [],
        }

        with (
            patch("app.services.integration_service.validate_source"),
            patch("app.services.integration_service.preview_source", new=AsyncMock(return_value=preview)),
            patch(
                "app.services.integration_service._resolve_inventory_location",
                new=AsyncMock(return_value=(branch, warehouse)),
            ),
        ):
            result = await preflight_source(db, source)

        self.assertTrue(result["success"])
        self.assertEqual(result["catalog"]["mapped_count"], 1)
        self.assertEqual(result["catalog"]["linked_count"], 1)
        self.assertEqual(result["inventory"]["mapped_count"], 1)
        self.assertTrue(any(check["code"] == "inventory_batch" and check["ok"] for check in result["checks"]))


class IntegrationInventoryBatchTests(unittest.IsolatedAsyncioTestCase):
    async def test_bulk_inventory_uses_provider_limit_and_data_rows(self):
        source = SimpleNamespace(
            id=uuid.uuid4(),
            base_url="https://provider.example.com",
            auth_type="none",
            credentials={},
            configuration={
                "endpoints": {
                    "inventory": {
                        "path": "/api/external/inventory",
                        "data_path": "data",
                        "batch": {"enabled": True, "query_param": "skus", "size": 100},
                    }
                }
            },
        )
        sku_map = {f"sku:SKU{index:03d}": object() for index in range(101)}
        requests = []

        async def request_json(url, headers):
            requests.append(url)
            requested_skus = parse_qs(urlsplit(url).query)["skus"][0].split(",")
            return 200, {
                "tipo": 1,
                "msg": "OK",
                "data": [{"sku": sku, "stock": "0", "product_id": sku} for sku in requested_skus],
                "meta": {"count": len(requested_skus)},
            }

        progress = []

        async def on_progress(value):
            progress.append(value)

        with patch("app.services.integration_service._request_json", new=request_json):
            rows = await _fetch_inventory(SimpleNamespace(), source, sku_map, {}, on_progress)

        self.assertEqual(len(requests), 2)
        self.assertEqual(len(parse_qs(urlsplit(requests[0]).query)["skus"][0].split(",")), 100)
        self.assertEqual(len(parse_qs(urlsplit(requests[1]).query)["skus"][0].split(",")), 1)
        self.assertEqual(len(rows), 101)
        self.assertEqual(rows[0]["stock"], "0")
        self.assertEqual(progress[-1]["percent"], 40)


class IntegrationProgressTests(unittest.IsolatedAsyncioTestCase):
    async def test_pagination_reports_progress_and_honors_response_page_count(self):
        source = SimpleNamespace(
            base_url="https://provider.example.com/api",
            auth_type="none",
            credentials={},
            configuration={
                "endpoints": {
                    "products": {
                        "path": "/products",
                        "pagination": {
                            "enabled": True,
                            "type": "page",
                            "page_param": "page",
                            "per_page_param": "per_page",
                            "per_page": 2,
                            "max_pages": 50,
                        },
                    }
                }
            },
        )
        requests = []

        async def request_json(url, headers):
            requests.append(url)
            page = len(requests)
            return 200, {
                "data": [{"id": f"{page}-a"}, {"id": f"{page}-b"}],
                "meta": {"page": page, "pages": 2, "total": 4},
            }

        progress = []

        async def on_progress(value):
            progress.append(value)

        with patch("app.services.integration_service._request_json", new=request_json):
            rows = await _fetch_entity(source, "products", on_progress)

        self.assertEqual(len(rows), 4)
        self.assertEqual(len(requests), 2)
        self.assertEqual(progress[-1]["items_received"], 4)
        self.assertEqual(progress[-1]["pages_total"], 2)
        self.assertEqual(progress[-1]["percent"], 40)

    async def test_pagination_does_not_treat_page_count_as_global_total(self):
        """A provider's ``meta.count`` usually describes the current page."""
        source = SimpleNamespace(
            base_url="https://provider.example.com/api",
            auth_type="none",
            credentials={},
            configuration={
                "endpoints": {
                    "products": {
                        "path": "/products",
                        "pagination": {
                            "enabled": True,
                            "type": "page",
                            "page_param": "page",
                            "per_page_param": "per_page",
                            "per_page": 2,
                            "max_pages": 50,
                        },
                    }
                }
            },
        )
        requests = []

        async def request_json(url, headers):
            requests.append(url)
            page = len(requests)
            if page <= 2:
                return 200, {
                    "data": [{"id": f"{page}-a"}, {"id": f"{page}-b"}],
                    "meta": {"count": 2},
                }
            return 200, {"data": [], "meta": {"count": 0}}

        with patch("app.services.integration_service._request_json", new=request_json):
            rows = await _fetch_entity(source, "products")

        self.assertEqual(len(rows), 4)
        self.assertEqual(len(requests), 3)

    async def test_pagination_rejects_a_repeated_page(self):
        source = SimpleNamespace(
            base_url="https://provider.example.com/api",
            auth_type="none",
            credentials={},
            configuration={
                "endpoints": {
                    "products": {
                        "path": "/products",
                        "pagination": {
                            "enabled": True,
                            "type": "page",
                            "page_param": "page",
                            "per_page_param": "per_page",
                            "per_page": 2,
                            "max_pages": 50,
                        },
                    }
                }
            },
        )

        async def request_json(_url, _headers):
            return 200, {
                "data": [{"id": "same-a"}, {"id": "same-b"}],
                "meta": {"total": 4},
            }

        with patch("app.services.integration_service._request_json", new=request_json):
            with self.assertRaisesRegex(IntegrationRequestError, "página 2.*repetida"):
                await _fetch_entity(source, "products")

    async def test_pagination_rejects_overlapping_product_identities(self):
        source = SimpleNamespace(
            base_url="https://provider.example.com/api",
            auth_type="none",
            credentials={},
            configuration={
                "mapping": {"product.external_id": "id"},
                "endpoints": {
                    "products": {
                        "path": "/products",
                        "pagination": {
                            "enabled": True,
                            "type": "page",
                            "page_param": "page",
                            "per_page_param": "per_page",
                            "per_page": 2,
                            "max_pages": 50,
                        },
                    }
                },
            },
        )
        requests = []

        async def request_json(_url, _headers):
            requests.append(1)
            if len(requests) == 1:
                return 200, {"data": [{"id": "a"}, {"id": "b"}], "meta": {"total": 4}}
            return 200, {"data": [{"id": "b"}, {"id": "c"}], "meta": {"total": 4}}

        with patch("app.services.integration_service._request_json", new=request_json):
            with self.assertRaisesRegex(IntegrationRequestError, "identificadores repetidos.*página 2"):
                await _fetch_entity(source, "products")

    async def test_cursor_pagination_uses_provider_token_and_stops_at_end(self):
        source = SimpleNamespace(
            base_url="https://provider.example.com/api",
            auth_type="none",
            credentials={},
            last_catalog_synced_at=None,
            configuration={
                "endpoints": {
                    "products": {
                        "path": "/products",
                        "pagination": {
                            "enabled": True,
                            "type": "cursor",
                            "cursor_param": "next",
                            "next_cursor_path": "meta.next_cursor",
                            "per_page_param": "limit",
                            "per_page": 2,
                            "max_pages": 10,
                        },
                    }
                }
            },
        )
        requests = []

        async def request_json(url, headers):
            requests.append(url)
            query = parse_qs(urlsplit(url).query)
            if query.get("next") == ["abc"]:
                return 200, {"data": [{"id": "3"}], "meta": {"next_cursor": None}}
            return 200, {
                "data": [{"id": "1"}, {"id": "2"}],
                "meta": {"next_cursor": "abc", "total": 3},
            }

        with patch("app.services.integration_service._request_json", new=request_json):
            rows = await _fetch_entity(source, "products")

        self.assertEqual([row["id"] for row in rows], ["1", "2", "3"])
        self.assertEqual(len(requests), 2)
        self.assertEqual(parse_qs(urlsplit(requests[0]).query)["limit"], ["2"])
        self.assertEqual(parse_qs(urlsplit(requests[1]).query)["next"], ["abc"])

    async def test_incremental_catalog_adds_watermark_with_configured_lookback(self):
        watermark = datetime(2026, 8, 21, 12, 0, 0)
        source = SimpleNamespace(
            base_url="https://provider.example.com/api",
            auth_type="none",
            credentials={},
            last_catalog_synced_at=watermark,
            configuration={
                "endpoints": {
                    "products": {
                        "path": "/products?tenant=lumefy",
                        "incremental": {
                            "enabled": True,
                            "query_param": "updated_after",
                            "lookback_minutes": 5,
                            "format": "iso8601",
                        },
                    }
                }
            },
        )
        requests = []

        async def request_json(url, headers):
            requests.append(url)
            return 200, {"data": []}

        with patch("app.services.integration_service._request_json", new=request_json):
            await _fetch_entity(source, "products")

        query = parse_qs(urlsplit(requests[0]).query)
        self.assertEqual(query["tenant"], ["lumefy"])
        self.assertEqual(query["updated_after"], ["2026-08-21T11:55:00Z"])

    async def test_cursor_rejects_next_url_on_another_origin(self):
        source = SimpleNamespace(
            base_url="https://provider.example.com/api",
            auth_type="none",
            credentials={},
            last_catalog_synced_at=None,
            configuration={
                "endpoints": {
                    "products": {
                        "path": "/products",
                        "pagination": {
                            "enabled": True,
                            "type": "cursor",
                            "next_cursor_path": "links.next",
                            "max_pages": 5,
                        },
                    }
                }
            },
        )

        async def request_json(url, headers):
            return 200, {"data": [{"id": "1"}], "links": {"next": "https://evil.example/items?cursor=x"}}

        with patch("app.services.integration_service._request_json", new=request_json):
            with self.assertRaises(IntegrationRequestError):
                await _fetch_entity(source, "products")

    def test_incremental_url_keeps_first_sync_full(self):
        source = SimpleNamespace(
            last_catalog_synced_at=None,
            configuration={
                "endpoints": {
                    "products": {
                        "incremental": {"enabled": True, "query_param": "changed_since"},
                    }
                }
            },
        )

        url, value = _incremental_request_url(
            source,
            "products",
            source.configuration["endpoints"]["products"],
            "https://provider.example.com/products",
        )

        self.assertEqual(url, "https://provider.example.com/products")
        self.assertIsNone(value)


if __name__ == "__main__":
    unittest.main()
