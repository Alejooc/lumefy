import unittest
from types import SimpleNamespace
from unittest.mock import Mock

from app.services.integration_variant_fields import apply_variant_fields


class IntegrationVariantFieldTests(unittest.TestCase):
    def test_applies_barcode_and_selected_attributes_with_import_provenance(self):
        variant = SimpleNamespace(barcode=None, attributes={"size": "M", "manual": "keep"})
        mapped_context = Mock(side_effect=lambda _item, _map, key, *_args: {
            "variant.barcode": 123,
            "variant.stock_temp": 2,
        }.get(key))
        merge = Mock(return_value=({"size": "L", "manual": "keep"}, {"size": "L"}))

        imported = apply_variant_fields(
            variant,
            {"sku": "V-1"},
            {},
            "variants[]",
            attribute_selection={"variant.attributes": ["size"]},
            detected_attribute_keys={"variant.attributes": ["size", "color", "legacy"]},
            pending_attribute_cleanup={"variant": ["legacy"]},
            imported_attributes={"size": "M", "legacy": "old"},
            mapped_context=mapped_context,
            collect_variant_attributes=Mock(return_value={"size": "L"}),
            merge_imported_attributes=merge,
        )

        self.assertEqual(variant.barcode, "123")
        self.assertEqual(imported, {"size": "L"})
        self.assertEqual(merge.call_args.args[1], {"size": "L", "stock_temp": 2})
        self.assertEqual(merge.call_args.args[2], {"size": "M", "legacy": "old"})
        self.assertEqual(merge.call_args.args[3], {"color", "legacy"})

    def test_unmapped_barcode_and_stock_do_not_overwrite_existing_data(self):
        variant = SimpleNamespace(barcode="existing", attributes={"color": "Blue"})
        merge = Mock(return_value=(variant.attributes, {}))
        apply_variant_fields(
            variant,
            {},
            {},
            "variants[]",
            attribute_selection={},
            detected_attribute_keys={},
            pending_attribute_cleanup={},
            imported_attributes={},
            mapped_context=Mock(return_value=None),
            collect_variant_attributes=Mock(return_value={}),
            merge_imported_attributes=merge,
        )
        self.assertEqual(variant.barcode, "existing")
        self.assertEqual(variant.attributes, {"color": "Blue"})


if __name__ == "__main__":
    unittest.main()
