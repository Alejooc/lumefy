import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.models.product_variant import ProductVariant
from app.services.integration_variant_records import find_or_create_variant


class IntegrationVariantRecordTests(unittest.IsolatedAsyncioTestCase):
    async def test_valid_external_link_reuses_variant_and_refreshes_source_fields(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        product = SimpleNamespace(id=uuid.uuid4())
        variant = SimpleNamespace(product_id=product.id, name="old", sku="OLD", is_active=False)
        link = SimpleNamespace(local_variant_id=uuid.uuid4())
        db = SimpleNamespace(get=AsyncMock(return_value=variant), execute=AsyncMock(), add=Mock())

        resolved, resolved_link, created = await find_or_create_variant(
            db, source, product, external_id="v-1", sku="NEW", name="New variant",
            find_link=AsyncMock(return_value=link),
        )

        self.assertIs(resolved, variant)
        self.assertIs(resolved_link, link)
        self.assertFalse(created)
        self.assertEqual((variant.name, variant.sku, variant.is_active), ("New variant", "NEW", True))
        db.execute.assert_not_awaited()

    async def test_foreign_product_link_is_rejected_before_sku_search_and_creation(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        product = SimpleNamespace(id=uuid.uuid4())
        foreign_variant = SimpleNamespace(id=uuid.uuid4(), product_id=uuid.uuid4())
        link = SimpleNamespace(local_variant_id=foreign_variant.id)
        result = Mock()
        result.scalars.return_value.first.return_value = None
        db = SimpleNamespace(get=AsyncMock(return_value=foreign_variant), execute=AsyncMock(return_value=result), add=Mock())

        variant, resolved_link, created = await find_or_create_variant(
            db, source, product, external_id="v-1", sku="V-1", name="Variant",
            find_link=AsyncMock(return_value=link),
        )

        statement = db.execute.await_args.args[0]
        self.assertIn("product_variants.product_id", str(statement))
        self.assertEqual(product.id, statement.compile().params["product_id_1"])
        self.assertIs(resolved_link, link)
        self.assertTrue(created)
        self.assertIsInstance(variant, ProductVariant)
        self.assertEqual(variant.product_id, product.id)
        db.add.assert_called_once_with(variant)


if __name__ == "__main__":
    unittest.main()
