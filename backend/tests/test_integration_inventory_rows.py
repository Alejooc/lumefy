import unittest

from app.services.integration_inventory_rows import normalize_inventory_row
from app.services.integration_field_map import mapped_value
from app.services.integration_values import as_float


class IntegrationInventoryRowTests(unittest.TestCase):
    def test_normalizes_identifiers_and_quantity_from_fallback_fields(self):
        row = normalize_inventory_row(
            {"variant_id": 12, "sku": " V-1 ", "product_id": 34, "quantity": "7.5"},
            {},
            mapped=mapped_value,
            as_float=as_float,
        )

        self.assertEqual(row.variant_external_id, "12")
        self.assertEqual(row.variant_sku, "V-1")
        self.assertEqual(row.external_id, "34")
        self.assertEqual(row.sku, "V-1")
        self.assertEqual(row.quantity, 7.5)

    def test_explicit_mapping_takes_precedence_and_invalid_quantity_stays_none(self):
        row = normalize_inventory_row(
            {"provider": {"code": "X"}, "sku": "fallback", "count": "bad"},
            {"inventory.sku": "provider.code", "inventory.quantity": "count"},
            mapped=mapped_value,
            as_float=as_float,
        )

        self.assertEqual(row.sku, "X")
        self.assertIsNone(row.quantity)


if __name__ == "__main__":
    unittest.main()
