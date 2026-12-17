import unittest
from types import SimpleNamespace

from app.services.integration_price_import import seed_product_prices, seed_variant_prices


class IntegrationPriceImportTests(unittest.TestCase):
    def test_product_prices_seed_new_and_empty_records_but_preserve_manual_values(self):
        created = SimpleNamespace(price=0, cost=0)
        seed_product_prices(created, external_price=12.5, external_cost=4, was_created=True)
        self.assertEqual((created.price, created.cost), (12.5, 4))

        existing = SimpleNamespace(price=20, cost=7)
        seed_product_prices(existing, external_price=12.5, external_cost=4, was_created=False)
        self.assertEqual((existing.price, existing.cost), (20, 7))

    def test_variant_can_supply_missing_product_baseline_and_tracks_deltas(self):
        product = SimpleNamespace(price=0, cost=0)
        variant = SimpleNamespace(price=0, cost=0, price_extra=0, cost_extra=0)

        seed_variant_prices(
            variant,
            product,
            external_price=15,
            external_cost=6,
            variant_was_created=True,
            product_external_price=None,
            product_external_cost=None,
        )

        self.assertEqual((product.price, product.cost), (15, 6))
        self.assertEqual((variant.price_extra, variant.cost_extra), (0, 0))

    def test_variant_delta_uses_product_price_when_available(self):
        product = SimpleNamespace(price=10, cost=3)
        variant = SimpleNamespace(price=0, cost=0, price_extra=0, cost_extra=0)

        seed_variant_prices(
            variant,
            product,
            external_price=14,
            external_cost=5,
            variant_was_created=True,
            product_external_price=10,
            product_external_cost=3,
        )

        self.assertEqual((variant.price, variant.cost), (14, 5))
        self.assertEqual((variant.price_extra, variant.cost_extra), (4, 2))
        self.assertEqual((product.price, product.cost), (10, 3))


if __name__ == "__main__":
    unittest.main()
