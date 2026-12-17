import unittest
import uuid

from sqlalchemy.dialects import postgresql

from app.services.storefront_catalog_public_query import build_public_catalog_query


class StorefrontCatalogPublicQueryTests(unittest.TestCase):
    def build(self, **overrides):
        values = {
            "storefront_id": uuid.uuid4(),
            "warehouse_id": uuid.uuid4(),
            "category_filter_selected": False,
            "category_ids": (),
            "product_types": (),
            "brand_names": (),
            "published_product_ids": (),
            "collection_slugs": (),
            "include_facets": True,
            "normalized_search": "",
        }
        values.update(overrides)
        return build_public_catalog_query(**values)

    def test_query_scopes_published_products_and_available_stock(self):
        storefront_id = uuid.uuid4()
        warehouse_id = uuid.uuid4()
        statement = self.build(storefront_id=storefront_id, warehouse_id=warehouse_id)
        compiled = statement.compile(dialect=postgresql.dialect())
        sql = str(compiled).lower()

        self.assertIn("published_products.storefront_id", sql)
        self.assertIn("published_products.is_active", sql)
        self.assertIn("published_products.is_published", sql)
        self.assertIn("products.is_active", sql)
        self.assertIn("inventory.warehouse_id", sql)
        self.assertIn("inventory.quantity > inventory.reserved_quantity", sql)
        self.assertIn(storefront_id, compiled.params.values())
        self.assertIn(warehouse_id, compiled.params.values())

    def test_filters_and_continuation_collection_scope_are_applied_in_sql(self):
        category_id = uuid.uuid4()
        published_id = uuid.uuid4()
        statement = self.build(
            category_filter_selected=True,
            category_ids=[category_id],
            product_types=["SHOES"],
            brand_names=["marca"],
            published_product_ids=[published_id],
            collection_slugs=["novedades"],
            include_facets=False,
        )
        compiled = statement.compile(dialect=postgresql.dialect())
        sql = str(compiled).lower()

        self.assertIn("products.category_id", sql)
        self.assertIn("products.product_type", sql)
        self.assertIn("brands.name", sql)
        self.assertIn("published_products.id", sql)
        self.assertIn("store_collection_products", sql)
        values = tuple(compiled.params.values())
        self.assertTrue(any(value == category_id or isinstance(value, list) and category_id in value for value in values))
        self.assertTrue(any(value == published_id or isinstance(value, list) and published_id in value for value in values))
        self.assertTrue(any(value == "novedades" or isinstance(value, list) and "novedades" in value for value in values))

    def test_collection_is_not_narrowed_when_loading_global_facets(self):
        statement = self.build(collection_slugs=["novedades"], include_facets=True)
        sql = str(statement.compile(dialect=postgresql.dialect())).lower()

        self.assertNotIn("store_collection_products", sql)

    def test_unknown_selected_category_stays_empty_instead_of_removing_the_filter(self):
        sql = str(self.build(category_filter_selected=True, category_ids=[])
                  .compile(dialect=postgresql.dialect())).lower()

        self.assertIn("products.category_id", sql)

    def test_search_loads_descriptions_and_searches_variants(self):
        statement = self.build(normalized_search="sombrero")
        compiled = statement.compile(dialect=postgresql.dialect())
        sql = str(compiled).lower()

        self.assertIn("products.description", sql.split(" from ", 1)[0])
        self.assertIn("published_products.custom_description", sql.split(" from ", 1)[0])
        self.assertIn("product_variants.barcode", sql)
        self.assertIn("lumefy_unaccent", sql)


if __name__ == "__main__":
    unittest.main()
