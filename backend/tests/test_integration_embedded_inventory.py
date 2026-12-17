import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.models.product import Product
from app.services.integration_embedded_inventory import load_embedded_inventory


class EmbeddedInventoryTests(unittest.IsolatedAsyncioTestCase):
    @staticmethod
    def collaborators(items):
        async def fetch_entity(source, entity, progress_callback):
            return items

        def mapped(item, _mapping, key, *fallbacks):
            field = {
                "product.external_id": "id",
                "product.sku": "sku",
                "product.stock": "stock",
            }.get(key)
            return item.get(field) if field else None

        def mapped_context(item, _mapping, _semantic_key, _prefix, *fallbacks):
            field = {"variant.external_id": "id", "variant.sku": "sku", "variant.stock": "stock"}.get(
                _semantic_key
            )
            return item.get(field) if field else None

        return {
            "fetch_entity": fetch_entity,
            "field_map": lambda _source: {},
            "mapped": mapped,
            "mapped_context": mapped_context,
            "as_list": lambda value: value if isinstance(value, list) else [],
            "value": lambda item, path: item.get("variants") if path == "variants[]" else None,
            "as_float": lambda value: None if value in (None, "") else float(value),
        }

    async def test_product_stock_without_variants_becomes_inventory_row(self):
        company_id = uuid.uuid4()
        product = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
        source = SimpleNamespace(company_id=company_id, configuration={})
        run = SimpleNamespace(items_failed=0)
        db = SimpleNamespace(get=AsyncMock())
        collaborators = self.collaborators([{"id": "p1", "sku": "S-1", "stock": "5"}])
        collaborators["linked_product"] = AsyncMock(return_value=product)
        collaborators["linked_variant"] = AsyncMock()

        rows = await load_embedded_inventory(db, source, run, **collaborators)

        self.assertEqual(rows, [{"product": product, "variant": None, "quantity": 5.0}])
        self.assertEqual(run.items_failed, 0)

    async def test_variant_stock_resolves_its_product(self):
        company_id = uuid.uuid4()
        product = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
        variant = SimpleNamespace(product_id=product.id)
        source = SimpleNamespace(company_id=company_id, configuration={})
        run = SimpleNamespace(items_failed=0)
        db = SimpleNamespace(get=AsyncMock(return_value=product))
        collaborators = self.collaborators(
            [{"id": "p1", "variants": [{"id": "v1", "sku": "V-1", "stock": "2"}]}]
        )
        collaborators["linked_product"] = AsyncMock(return_value=product)
        collaborators["linked_variant"] = AsyncMock(return_value=variant)

        rows = await load_embedded_inventory(db, source, run, **collaborators)

        self.assertEqual(rows, [{"product": product, "variant": variant, "quantity": 2.0}])
        db.get.assert_awaited_once_with(Product, product.id)
        self.assertEqual(run.items_failed, 0)

    async def test_unresolved_variant_counts_as_failed_item(self):
        source = SimpleNamespace(company_id=uuid.uuid4(), configuration={})
        run = SimpleNamespace(items_failed=0)
        db = SimpleNamespace(get=AsyncMock())
        collaborators = self.collaborators(
            [{"id": "p1", "variants": [{"id": "v1", "stock": "2"}]}]
        )
        collaborators["linked_product"] = AsyncMock(return_value=None)
        collaborators["linked_variant"] = AsyncMock(return_value=None)

        rows = await load_embedded_inventory(db, source, run, **collaborators)

        self.assertEqual(rows, [])
        self.assertEqual(run.items_failed, 1)


if __name__ == "__main__":
    unittest.main()
