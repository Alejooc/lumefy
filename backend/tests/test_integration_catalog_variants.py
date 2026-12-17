import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_catalog_variants import sync_catalog_variants


class IntegrationCatalogVariantsTests(unittest.IsolatedAsyncioTestCase):
    async def test_syncs_variant_link_price_and_embedded_stock(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        product = SimpleNamespace(id=uuid.uuid4())
        variant = SimpleNamespace(id=uuid.uuid4())
        run = SimpleNamespace(items_failed=0)
        row = {"id": "variant-1", "sku": "V-1", "name": "Size M", "price": "12", "cost": "4", "stock": "3"}
        db = SimpleNamespace(flush=AsyncMock(), add=Mock())
        created_link = AsyncMock(return_value=(variant, None, True))
        snapshot = AsyncMock()
        seed = Mock()
        apply_fields = Mock(return_value={"size": "M"})

        rows, external, embedded = await sync_catalog_variants(
            db,
            source,
            product,
            {"variants": [row]},
            {},
            variants_path="variants",
            variants_prefix="variants[]",
            product_external_id="product-1",
            run=run,
            product_external_price=10,
            product_external_cost=3,
            attribute_selection={},
            detected_attribute_keys={},
            pending_attribute_cleanup={},
            as_list=lambda value: value if isinstance(value, list) else [],
            value=lambda item, path: item.get(path),
            mapped_context=lambda item, _mapping, key, _prefix, *fallbacks: next(
                (item[key] for key in (key, *fallbacks) if item.get(key) not in (None, "")), None
            ),
            as_float=lambda value: float(value) if value not in (None, "") else None,
            record_error=Mock(),
            find_or_create=created_link,
            find_link=AsyncMock(),
            upsert_price_snapshot=snapshot,
            seed_prices=seed,
            apply_fields=apply_fields,
            collect_variant_attributes=Mock(),
            merge_imported_attributes=Mock(),
        )

        self.assertEqual(rows, [row])
        self.assertEqual(external, {"variant-1": variant, "sku:V-1": variant})
        self.assertEqual(embedded, [{
            "product": product, "variant": variant, "external_id": "variant-1",
            "sku": "V-1", "quantity": 3.0, "raw": row,
        }])
        created_link.assert_awaited_once()
        snapshot.assert_awaited_once()
        self.assertEqual(db.flush.await_count, 2)
        link = db.add.call_args.args[0]
        self.assertEqual((link.external_id, link.local_product_id, link.local_variant_id,
                          link.external_sku, link.imported_attributes),
                         ("variant-1", product.id, variant.id, "V-1", {"size": "M"}))
        seed.assert_called_once_with(
            variant, product, external_price=12.0, external_cost=4.0, variant_was_created=True,
            product_external_price=10, product_external_cost=3,
        )

    async def test_missing_variant_identity_records_failure_without_creating(self):
        run = SimpleNamespace(items_failed=0)
        record_error = Mock()
        create = AsyncMock()
        result = await sync_catalog_variants(
            SimpleNamespace(flush=AsyncMock(), add=Mock()),
            SimpleNamespace(company_id="tenant"),
            SimpleNamespace(id="product"),
            {"variants": [{"sku": "NO-ID"}]},
            {},
            variants_path="variants",
            variants_prefix="variants[]",
            product_external_id="p-1",
            run=run,
            product_external_price=None,
            product_external_cost=None,
            attribute_selection={},
            detected_attribute_keys={},
            pending_attribute_cleanup={},
            as_list=lambda value: value,
            value=lambda item, path: item.get(path),
            mapped_context=lambda item, _mapping, key, _prefix, *fallbacks: next(
                (item[key] for key in (key, *fallbacks) if item.get(key) not in (None, "")), None
            ),
            as_float=lambda value: None,
            record_error=record_error,
            find_or_create=create,
            find_link=AsyncMock(),
            upsert_price_snapshot=AsyncMock(),
            seed_prices=Mock(),
            apply_fields=Mock(),
            collect_variant_attributes=Mock(),
            merge_imported_attributes=Mock(),
        )
        self.assertEqual(run.items_failed, 1)
        self.assertEqual(result[1:], ({}, []))
        record_error.assert_called_once_with(run, "variant_missing_identity", product_external_id="p-1", variant_sku="NO-ID")
        create.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
