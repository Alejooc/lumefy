import unittest
from types import SimpleNamespace

from app.services.integration_field_map import mapped_value
from app.services.integration_product_fields import apply_product_fields
from app.services.integration_values import as_bool, as_choice, as_float


class IntegrationProductFieldTests(unittest.TestCase):
    def test_maps_scalars_and_returns_normalized_primary_image(self):
        product = SimpleNamespace()
        source = SimpleNamespace(configuration={"asset_base_url": "https://cdn.example.test/catalog/"})

        image = apply_product_fields(
            product,
            source,
            {
                "description": "A product",
                "image": "images/item.png",
                "weight": "1.25",
                "manage_stock": "yes",
                "product_type": "service",
                "tracking": "lot",
                "ean": 12345,
            },
            {},
            mapped=mapped_value,
            as_float=as_float,
            as_bool=as_bool,
            as_choice=as_choice,
            asset_url=lambda src, value: f"https://assets.test/{value}",
        )

        self.assertEqual(image, "https://assets.test/images/item.png")
        self.assertEqual(product.description, "A product")
        self.assertEqual(product.barcode, "12345")
        self.assertEqual(product.weight, 1.25)
        self.assertTrue(product.track_inventory)
        self.assertEqual(product.product_type, "SERVICE")
        self.assertEqual(product.tracking_type, "LOT")
        self.assertNotIn("image_url", vars(product))

    def test_custom_mapping_precedes_invalid_fallback_and_ignores_invalid_values(self):
        product = SimpleNamespace(weight=9, product_type="STORABLE")
        source = SimpleNamespace(configuration={})
        apply_product_fields(
            product,
            source,
            {"dimensions": {"weight": "2.5"}, "weight": "bad", "product_type": "unknown"},
            {"product.weight": "dimensions.weight"},
            mapped=mapped_value,
            as_float=as_float,
            as_bool=as_bool,
            as_choice=as_choice,
            asset_url=lambda _source, value: str(value),
        )
        self.assertEqual(product.weight, 2.5)
        self.assertEqual(product.product_type, "STORABLE")


if __name__ == "__main__":
    unittest.main()
