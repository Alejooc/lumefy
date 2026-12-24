from types import SimpleNamespace
import unittest

from app.services.storefront_collections import product_rule_facts, rules_match_product, validate_collection_rule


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

    def test_supplier_and_brand_are_distinct_with_legacy_vendor_preserved(self):
        supplier = SimpleNamespace(name="Distribuidora Norte", is_active=True)
        product = SimpleNamespace(
            name="Sábana", description="", brand=SimpleNamespace(name="Casa Azul"),
            supplier=supplier, suppliers=[], category=None, variants=[], product_type=None,
            attributes={}, sku="S-1", price=10, is_active=True,
        )
        facts = product_rule_facts(SimpleNamespace(
            product=product, custom_title=None, custom_description=None,
            price_override=None, is_published=True,
        ))
        exact_supplier = SimpleNamespace(field="supplier", operator="equals", value="Distribuidora Norte", is_active=True)
        brand_as_supplier = SimpleNamespace(field="supplier", operator="contains", value="Casa Azul", is_active=True)
        legacy_vendor = SimpleNamespace(field="vendor", operator="contains", value="Casa Azul", is_active=True)

        self.assertTrue(rules_match_product([exact_supplier], "all", facts))
        self.assertFalse(rules_match_product([brand_as_supplier], "all", facts))
        self.assertTrue(rules_match_product([legacy_vendor], "all", facts))

    def test_supplier_rules_check_each_active_supplier_and_negative_requires_a_supplier(self):
        facts = {"supplier": ["Norte", "Sur"]}
        exact_sur = SimpleNamespace(field="supplier", operator="equals", value="Sur", is_active=True)
        exclude_north = SimpleNamespace(field="supplier", operator="not_equals", value="Norte", is_active=True)
        self.assertTrue(rules_match_product([exact_sur], "all", facts))
        self.assertFalse(rules_match_product([exclude_north], "all", facts))
        self.assertFalse(rules_match_product([exclude_north], "all", {"supplier": []}))

    def test_product_facts_include_active_variant_suppliers_but_keep_legacy_vendor(self):
        company_id = "company-a"
        product = SimpleNamespace(
            id="product-a", company_id=company_id, name="Sábana", description="",
            brand=SimpleNamespace(name="Casa Azul", is_active=True),
            supplier=SimpleNamespace(name="Distribuidora Norte", is_active=True, company_id=company_id),
            supplier_links=[
                SimpleNamespace(company_id=company_id, variant_id=None, is_active=True,
                                supplier=SimpleNamespace(name="Distribuidora Sur", is_active=True, company_id=company_id)),
                SimpleNamespace(company_id=company_id, variant_id="variant-a", is_active=True,
                                supplier=SimpleNamespace(name="Solo variante", is_active=True, company_id=company_id)),
                SimpleNamespace(company_id="company-b", variant_id=None, is_active=True,
                                supplier=SimpleNamespace(name="Ajeno", is_active=True, company_id="company-b")),
            ], category=None, variants=[], product_type="STORABLE", attributes={}, sku="S-1", price=10,
            is_active=True,
        )
        facts = product_rule_facts(SimpleNamespace(
            product=product, custom_title=None, custom_description=None,
            price_override=None, is_published=True,
        ))
        self.assertEqual(facts["supplier"], ["Distribuidora Sur", "Solo variante", "Distribuidora Norte"])
        self.assertEqual(facts["vendor"], "Distribuidora Sur / Distribuidora Norte / Casa Azul")
        self.assertTrue(rules_match_product([
            SimpleNamespace(field="supplier", operator="equals", value="Solo variante", is_active=True)
        ], "all", facts))
        self.assertFalse(rules_match_product([
            SimpleNamespace(field="supplier", operator="contains", value="Casa Azul", is_active=True)
        ], "all", facts))


if __name__ == "__main__":
    unittest.main()
