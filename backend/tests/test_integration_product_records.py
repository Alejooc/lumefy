import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.models.product import Product
from app.services.integration_product_records import find_or_create_product


class IntegrationProductRecordTests(unittest.IsolatedAsyncioTestCase):
    async def test_valid_link_is_reused_without_sku_search(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        product = SimpleNamespace(company_id=source.company_id)
        link = SimpleNamespace(local_product_id=uuid.uuid4())
        db = SimpleNamespace(get=AsyncMock(return_value=product), execute=AsyncMock(), add=Mock())
        find_link = AsyncMock(return_value=link)

        result, result_link, created = await find_or_create_product(
            db, source, external_id="external-1", name="Product", sku="SKU-1", find_link=find_link,
        )

        self.assertIs(result, product)
        self.assertIs(result_link, link)
        self.assertFalse(created)
        db.execute.assert_not_awaited()

    async def test_foreign_link_falls_back_to_tenant_scoped_sku_before_creation(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        foreign_product = SimpleNamespace(company_id=uuid.uuid4())
        link = SimpleNamespace(local_product_id=uuid.uuid4())
        rows = Mock()
        rows.scalars.return_value.first.return_value = None
        db = SimpleNamespace(get=AsyncMock(return_value=foreign_product), execute=AsyncMock(return_value=rows), add=Mock())

        product, result_link, created = await find_or_create_product(
            db, source, external_id="external-1", name="Product", sku="SKU-1",
            find_link=AsyncMock(return_value=link),
        )

        statement = db.execute.await_args.args[0]
        self.assertIn("products.company_id", str(statement))
        self.assertIn(source.company_id, statement.compile().params.values())
        self.assertIsInstance(product, Product)
        self.assertEqual((product.company_id, product.name, product.sku),
                         (source.company_id, "Product", "SKU-1"))
        self.assertIs(result_link, link)
        self.assertTrue(created)
        db.add.assert_called_once_with(product)


if __name__ == "__main__":
    unittest.main()
