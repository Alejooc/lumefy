from types import SimpleNamespace
import unittest

from app.services.storefront_collections import rules_match_product, validate_collection_rule


class StorefrontCollectionRuleTests(unittest.TestCase):
    def test_rule_validation_rejects_nonfinite_numbers_and_accepts_text_equality(self):
        for value in ("NaN", "Infinity", "-Infinity", "not a number"):
            rule = SimpleNamespace(field="price", operator="equals", value=value)
            with self.assertRaises(ValueError):
                validate_collection_rule(rule)
            self.assertFalse(rules_match_product(
                [SimpleNamespace(**vars(rule), is_active=True)], "all", {"price": 10}
            ))
        validate_collection_rule(SimpleNamespace(field="price", operator="greater_than", value="1,5"))
        validate_collection_rule(SimpleNamespace(field="title", operator="equals", value="Cortina"))
        with self.assertRaises(ValueError):
            validate_collection_rule(SimpleNamespace(field="title", operator="greater_than", value="1"))

    def test_title_starts_with_is_case_and_accent_insensitive(self):
        rules = [SimpleNamespace(field="title", operator="starts_with", value="cortina", is_active=True)]

        self.assertTrue(rules_match_product(rules, "all", {"title": "CÓRTINA Blackout"}))

    def test_all_conditions_excludes_a_forbidden_title_word(self):
        rules = [
            SimpleNamespace(field="title", operator="starts_with", value="cortina", is_active=True),
            SimpleNamespace(field="title", operator="not_contains", value="infantil", is_active=True),
        ]

        self.assertTrue(rules_match_product(rules, "all", {"title": "Cortina Blackout"}))
        self.assertFalse(rules_match_product(rules, "all", {"title": "Cortina Infantil"}))


if __name__ == "__main__":
    unittest.main()
