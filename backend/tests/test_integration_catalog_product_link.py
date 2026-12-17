import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import Mock

from app.models.integration import IntegrationRecordLink
from app.services.integration_catalog_product_link import persist_catalog_product_link


class IntegrationCatalogProductLinkTests(unittest.IsolatedAsyncioTestCase):
    async def test_creates_link_and_indexes_by_external_id_and_sku(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        product = SimpleNamespace(id=uuid.uuid4())
        db = SimpleNamespace(add=Mock())
        external_products = {}
        item = {"id": "ext-1", "name": "Hat"}
        imported = {"color": "Blue"}

        link = await persist_catalog_product_link(
            db, source, product, item,
            external_id="ext-1", sku="HAT-1", imported_attributes=imported,
            link=None, external_products=external_products,
        )

        self.assertIsInstance(link, IntegrationRecordLink)
        self.assertEqual((link.company_id, link.source_id, link.entity_type, link.external_id),
                         (source.company_id, source.id, "product", "ext-1"))
        self.assertEqual((link.local_product_id, link.external_sku, link.raw_payload, link.imported_attributes),
                         (product.id, "HAT-1", item, imported))
        self.assertTrue(link.is_active)
        self.assertIsNotNone(link.last_synced_at)
        self.assertEqual(external_products, {"ext-1": product, "sku:HAT-1": product})
        db.add.assert_called_once_with(link)

    async def test_updates_existing_link_and_does_not_add_sku_alias_when_missing(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        product = SimpleNamespace(id=uuid.uuid4())
        link = SimpleNamespace(is_active=False)
        db = SimpleNamespace(add=Mock())
        external_products = {"sku:OLD": object()}

        result = await persist_catalog_product_link(
            db, source, product, {"id": "ext-2"},
            external_id="ext-2", sku=None, imported_attributes={},
            link=link, external_products=external_products,
        )

        self.assertIs(result, link)
        self.assertTrue(link.is_active)
        self.assertEqual(link.local_product_id, product.id)
        self.assertIsNone(link.external_sku)
        self.assertIn("ext-2", external_products)
        self.assertIn("sku:OLD", external_products)
        db.add.assert_not_called()


if __name__ == "__main__":
    unittest.main()
