import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.models.product import Product
from app.services.integration_inventory_targets import resolve_inventory_targets


class IntegrationInventoryTargetTests(unittest.IsolatedAsyncioTestCase):
    async def test_variant_match_resolves_its_parent_product(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        variant = SimpleNamespace(product_id=uuid.uuid4())
        parent = SimpleNamespace(id=variant.product_id)
        db = SimpleNamespace(get=AsyncMock(return_value=parent))
        linked_product = AsyncMock()
        linked_variant = AsyncMock()

        product, resolved_variant = await resolve_inventory_targets(
            db,
            source,
            external_id="external-product",
            sku="P-1",
            variant_external_id="external-variant",
            variant_sku="V-1",
            external_products={"external-product": SimpleNamespace(id="wrong-parent")},
            external_variants={"external-variant": variant},
            linked_product=linked_product,
            linked_variant=linked_variant,
        )

        self.assertIs(product, parent)
        self.assertIs(resolved_variant, variant)
        db.get.assert_awaited_once_with(Product, variant.product_id)
        linked_product.assert_not_awaited()
        linked_variant.assert_not_awaited()

    async def test_sku_variant_fallback_runs_before_product_fallback(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        variant = SimpleNamespace(product_id=uuid.uuid4())
        parent = SimpleNamespace(id=variant.product_id)
        db = SimpleNamespace(get=AsyncMock(return_value=parent))
        linked_product = AsyncMock()
        linked_variant = AsyncMock(return_value=variant)

        product, resolved_variant = await resolve_inventory_targets(
            db,
            source,
            external_id=None,
            sku="P-1",
            variant_external_id=None,
            variant_sku="V-1",
            external_products={},
            external_variants={},
            linked_product=linked_product,
            linked_variant=linked_variant,
        )

        self.assertIs(product, parent)
        self.assertIs(resolved_variant, variant)
        linked_variant.assert_awaited_once_with(db, source, None, "V-1")
        linked_product.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
