import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.models.brand import Brand
from app.models.category import Category
from app.models.product import Product
from app.models.product_image import ProductImage
from app.models.product_variant import ProductVariant
from app.models.storefront import PublishedProduct
from app.services.storefront_catalog_relations import (
    attach_public_catalog_relations,
    attach_visible_product_images,
)


def result(rows):
    return SimpleNamespace(scalars=lambda: SimpleNamespace(all=lambda: rows))


class StorefrontCatalogRelationsTests(unittest.IsolatedAsyncioTestCase):
    async def test_attaches_batched_variant_category_and_brand_rows(self):
        company_id = uuid.uuid4()
        storefront_id = uuid.uuid4()
        product_id = uuid.uuid4()
        category_id = uuid.uuid4()
        brand_id = uuid.uuid4()
        variant = ProductVariant(id=uuid.uuid4(), product_id=product_id, sku="sku-1")
        category = Category(id=category_id, name="Gorras", company_id=company_id)
        brand = Brand(id=brand_id, name="Lumefy", company_id=company_id)
        product = Product(
            id=product_id, name="Gorra", company_id=company_id,
            category_id=category_id, brand_id=brand_id,
        )
        published = PublishedProduct(
            id=uuid.uuid4(), storefront_id=storefront_id, product_id=product_id,
        )
        db = SimpleNamespace(execute=AsyncMock(side_effect=[result([variant]), result([category]), result([brand])]))

        published_rows, products_by_id = await attach_public_catalog_relations(db, [(published, product)])

        self.assertEqual(published_rows, [published])
        self.assertEqual(products_by_id, {product_id: product})
        self.assertIs(published.product, product)
        self.assertEqual(product.variants, [variant])
        self.assertIs(product.category, category)
        self.assertIs(product.brand, brand)
        self.assertEqual(db.execute.await_count, 3)

    async def test_empty_rows_do_not_run_relationship_queries(self):
        db = SimpleNamespace(execute=AsyncMock())

        result_rows, products_by_id = await attach_public_catalog_relations(db, [])

        self.assertEqual(result_rows, [])
        self.assertEqual(products_by_id, {})
        db.execute.assert_not_awaited()

    async def test_product_without_optional_relations_gets_empty_variants(self):
        product_id = uuid.uuid4()
        product = Product(id=product_id, name="Gorra", company_id=uuid.uuid4())
        published = PublishedProduct(id=uuid.uuid4(), storefront_id=uuid.uuid4(), product_id=product_id)
        db = SimpleNamespace(execute=AsyncMock(return_value=result([])))

        await attach_public_catalog_relations(db, [(published, product)])

        self.assertEqual(product.variants, [])
        self.assertIsNone(product.category)
        self.assertIsNone(product.brand)
        db.execute.assert_awaited_once()

    async def test_visible_page_images_are_loaded_and_attached(self):
        product_id = uuid.uuid4()
        product = Product(id=product_id, name="Gorra", company_id=uuid.uuid4())
        published = PublishedProduct(id=uuid.uuid4(), storefront_id=uuid.uuid4(), product_id=product_id)
        published.product = product
        image = ProductImage(id=uuid.uuid4(), product_id=product_id, image_url="/static/hat.jpg")
        db = SimpleNamespace(execute=AsyncMock(return_value=result([image])))

        await attach_visible_product_images(db, [published])

        self.assertEqual(product.images, [image])
        self.assertIn("product_images.product_id", str(db.execute.await_args.args[0]))

    async def test_empty_visible_page_skips_image_query(self):
        db = SimpleNamespace(execute=AsyncMock())

        await attach_visible_product_images(db, [])

        db.execute.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
