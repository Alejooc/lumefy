import unittest
import uuid
from types import SimpleNamespace

from app.services.pricing import PriceListContext, _external_values_for_source


class ExternalPriceCurrencyTests(unittest.TestCase):
    def setUp(self):
        self.source_id = uuid.uuid4()
        self.product_id = uuid.uuid4()
        self.product = SimpleNamespace(id=self.product_id)

    def context(self, target_currency, snapshot_currency):
        return PriceListContext(
            price_list=SimpleNamespace(currency=target_currency),
            external_by_source={self.source_id: {(self.product_id, None): (80, 40)}},
            external_currency_by_source={self.source_id: {(self.product_id, None): snapshot_currency}},
        )

    def test_external_values_used_only_when_declared_currencies_match(self):
        values = _external_values_for_source(self.context("cop", "COP"), self.source_id, self.product, None)
        self.assertEqual(values, (80, 40))

    def test_mismatched_or_missing_currency_never_implies_conversion(self):
        self.assertIsNone(_external_values_for_source(self.context("USD", "COP"), self.source_id, self.product, None))
        self.assertIsNone(_external_values_for_source(self.context("COP", None), self.source_id, self.product, None))

    def test_two_sources_keep_independent_values_for_the_same_local_product(self):
        second_source = uuid.uuid4()
        context = PriceListContext(
            price_list=SimpleNamespace(currency="COP"),
            external_by_source={
                self.source_id: {(self.product_id, None): (80, 40)},
                second_source: {(self.product_id, None): (95, 55)},
            },
            external_currency_by_source={
                self.source_id: {(self.product_id, None): "COP"},
                second_source: {(self.product_id, None): "COP"},
            },
        )
        self.assertEqual(_external_values_for_source(context, self.source_id, self.product, None), (80, 40))
        self.assertEqual(_external_values_for_source(context, second_source, self.product, None), (95, 55))


if __name__ == "__main__":
    unittest.main()
