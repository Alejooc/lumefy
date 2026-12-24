import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_catalog_product import sync_catalog_product
from app.services.integration_field_map import mapped_value
from app.services.integration_values import as_float


class IntegrationCatalogProductTests(unittest.IsolatedAsyncioTestCase):
    async def test_processes_product_preserves_order_and_collects_variants_and_stock(self):
        tenant_id = uuid.uuid4()
        source = SimpleNamespace(company_id=tenant_id, configuration={})
        product = SimpleNamespace(id=uuid.uuid4(), attributes={"manual": "keep"})
        link = SimpleNamespace(imported_attributes={"old": "value"})
        db = SimpleNamespace(flush=AsyncMock(), add=Mock())
        run = SimpleNamespace(items_failed=0, products_created=0, products_updated=0)
        item = {"id": "p-1", "name": "Hat", "stock": "4"}
        external_products = {}
        variants = {"v-1": object()}
        inventory = [{"variant": "embedded"}]
        merge = Mock(return_value=({"manual": "keep", "category": "A"}, {"category": "A"}))
        sync_values = AsyncMock(return_value=("https://local/image.jpg", 8.0, 3.0))
        persist_link = AsyncMock()
        sync_variants = AsyncMock(return_value=([], variants, inventory))

        resolved_variants, embedded = await sync_catalog_product(
            db,
            source,
            run,
            item,
            {},
            external_products,
            variants_path="variants[]",
            variants_prefix="variants[]",
            mapped=mapped_value,
            as_float=as_float,
            record_error=Mock(),
            find_or_create_product=AsyncMock(return_value=(product, link, True)),
            sync_product_values=sync_values,
            apply_product_units=AsyncMock(),
            prepare_product_attributes=Mock(return_value=({"raw": "value"}, {"removed"})),
            apply_product_references=AsyncMock(return_value={"category": "A"}),
            merge_imported_attributes=merge,
            sync_product_images=AsyncMock(),
            persist_product_link=persist_link,
            sync_variants=sync_variants,
            find_link=AsyncMock(),
        )

        self.assertEqual((run.products_created, run.products_updated), (1, 0))
        self.assertEqual(product.attributes, {"manual": "keep", "category": "A"})
        self.assertEqual(resolved_variants, variants)
        self.assertEqual(embedded[-1]["quantity"], 4.0)
        self.assertEqual(embedded[-1]["product"], product)
        self.assertEqual(len(embedded), 2)
        self.assertEqual(merge.call_args.args[2], {"old": "value"})
        self.assertEqual(merge.call_args.args[3], {"removed"})
        self.assertIs(sync_values.await_args.kwargs["flush"], db.flush)
        persist_link.assert_awaited_once()
        self.assertEqual(db.add.call_args.args[0].event_type, "product.changed")
        sync_variants.assert_awaited_once_with(
            db, source, product, item, {}, variants_path="variants[]", variants_prefix="variants[]",
            product_external_id="p-1", run=run, product_external_price=8.0,
            product_external_cost=3.0, attribute_selection={}, detected_attribute_keys={},
            pending_attribute_cleanup={},
        )


if __name__ == "__main__":
    unittest.main()
