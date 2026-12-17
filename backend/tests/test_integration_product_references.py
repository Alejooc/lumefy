import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_product_references import apply_product_references
from app.services.integration_field_map import mapped_value
from app.services.integration_values import as_text


class IntegrationProductReferenceTests(unittest.IsolatedAsyncioTestCase):
    async def test_resolves_references_and_keeps_external_metadata(self):
        db = object()
        source = SimpleNamespace(company_id="tenant")
        product = SimpleNamespace()
        brand = SimpleNamespace(id="brand-local")
        supplier = SimpleNamespace(id="supplier-local")
        sync_brand = AsyncMock(return_value=brand)
        sync_supplier = AsyncMock(return_value=supplier)
        sync_category = AsyncMock(return_value="category-local")
        attributes = {"existing": "value"}

        result = await apply_product_references(
            db,
            source,
            product,
            {
                "category_id": 17,
                "category_name": "Shoes",
                "brand_id": "B-1",
                "brand_name": "North",
                "supplier_id": 29,
                "supplier_name": "Supply Co",
                "line_id": 42,
                "line_name": "Outdoor",
            },
            {},
            attributes,
            mapped=mapped_value,
            as_text=as_text,
            sync_brand=sync_brand,
            sync_supplier=sync_supplier,
            sync_category=sync_category,
        )

        self.assertEqual((product.brand_id, product.supplier_id, product.category_id),
                         ("brand-local", "supplier-local", "category-local"))
        self.assertEqual(result, {
            "existing": "value", "external_category_id": "17", "category_name": "Shoes",
            "external_brand_id": "B-1", "brand_name": "North", "external_supplier_id": "29",
            "supplier_name": "Supply Co", "linea_id": 42, "linea_name": "Outdoor",
        })
        sync_brand.assert_awaited_once_with(db, source, "B-1", "North")
        sync_supplier.assert_awaited_once_with(db, source, 29, "Supply Co")
        sync_category.assert_awaited_once_with(db, source, "Shoes")

    async def test_missing_references_do_not_clear_existing_relations(self):
        product = SimpleNamespace(brand_id="keep-brand", supplier_id="keep-supplier", category_id="keep-category")
        sync = AsyncMock(return_value=None)
        attributes = {}
        result = await apply_product_references(
            object(), object(), product, {}, {}, attributes,
            mapped=mapped_value, as_text=as_text, sync_brand=sync, sync_supplier=sync, sync_category=sync,
        )
        self.assertEqual((product.brand_id, product.supplier_id, product.category_id),
                         ("keep-brand", "keep-supplier", "keep-category"))
        self.assertEqual(result, {})


if __name__ == "__main__":
    unittest.main()
