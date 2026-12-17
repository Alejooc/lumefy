import unittest
from unittest.mock import Mock

from app.services.integration_product_attributes import prepare_product_attributes


class IntegrationProductAttributeTests(unittest.TestCase):
    def test_unselected_detected_and_pending_keys_are_marked_for_cleanup(self):
        collect = Mock(return_value={"size": "M"})
        attributes, stale = prepare_product_attributes(
            {"size": "M"},
            {"product.attributes.size": "size"},
            attribute_selection={"product.attributes.size": ["size"]},
            detected_attribute_keys={
                "product.attributes.size": ["size", "legacy"],
                "product.name": ["keep"],
            },
            pending_attribute_cleanup={"product": ["stale-from-previous-run"]},
            collect_attributes=collect,
        )

        self.assertEqual(attributes, {"size": "M"})
        self.assertEqual(stale, {"legacy", "stale-from-previous-run"})
        collect.assert_called_once_with({"size": "M"}, {"product.attributes.size": "size"},
                                       {"product.attributes.size": ["size"]})

    def test_missing_selection_preserves_detected_attributes_for_review(self):
        attributes, stale = prepare_product_attributes(
            {},
            {},
            attribute_selection={},
            detected_attribute_keys={"product.attributes.material": ["cotton"]},
            pending_attribute_cleanup={},
            collect_attributes=Mock(return_value={}),
        )
        self.assertEqual(attributes, {})
        self.assertEqual(stale, set())


if __name__ == "__main__":
    unittest.main()
