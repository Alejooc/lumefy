import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_catalog_product_values import sync_catalog_product_values
from app.services.integration_field_map import mapped_value
from app.services.integration_product_fields import apply_product_fields
from app.services.integration_values import as_bool, as_choice, as_float


class IntegrationCatalogProductValueTests(unittest.IsolatedAsyncioTestCase):
    async def test_applies_catalog_defaults_fields_and_price_snapshot(self):
        source = SimpleNamespace(company_id="tenant")
        product = SimpleNamespace(is_active=False, sale_ok=False, purchase_ok=False, sku="KEEP", price=0, cost=0)
        item = {"description": "Imported", "price": "12.5", "cost": "5"}
        db = SimpleNamespace(flush=AsyncMock())
        snapshot = AsyncMock()
        seed = Mock()

        primary_image, price, cost = await sync_catalog_product_values(
            db,
            source,
            product,
            item,
            {},
            external_id="p-1",
            name="Provider name",
            sku=None,
            was_created=True,
            mapped=mapped_value,
            as_float=as_float,
            as_bool=as_bool,
            as_choice=as_choice,
            apply_fields=apply_product_fields,
            asset_url=lambda _source, value: str(value),
            flush=db.flush,
            upsert_price_snapshot=snapshot,
            seed_prices=seed,
        )

        self.assertIsNone(primary_image)
        self.assertEqual((price, cost), (12.5, 5.0))
        self.assertEqual((product.name, product.sku, product.description),
                         ("Provider name", "KEEP", "Imported"))
        self.assertTrue(product.is_active)
        self.assertTrue(product.sale_ok)
        self.assertTrue(product.purchase_ok)
        db.flush.assert_awaited_once()
        snapshot.assert_awaited_once_with(
            db, source, entity_type="product", external_id="p-1", product=product,
            variant=None, external_price=12.5, external_cost=5.0,
        )
        seed.assert_called_once_with(product, external_price=12.5, external_cost=5.0, was_created=True)

    async def test_missing_provider_prices_are_passed_through_without_seeding_values(self):
        product = SimpleNamespace(is_active=True, sale_ok=True, purchase_ok=True, sku=None)
        snapshot = AsyncMock()
        seed = Mock()
        result = await sync_catalog_product_values(
            SimpleNamespace(flush=AsyncMock()),
            SimpleNamespace(company_id="tenant"),
            product,
            {},
            {},
            external_id="p-2",
            name="Product",
            sku=None,
            was_created=False,
            mapped=mapped_value,
            as_float=as_float,
            as_bool=as_bool,
            as_choice=as_choice,
            apply_fields=apply_product_fields,
            asset_url=lambda _source, value: str(value),
            flush=AsyncMock(),
            upsert_price_snapshot=snapshot,
            seed_prices=seed,
        )
        self.assertEqual(result, (None, None, None))
        snapshot.assert_awaited_once()
        seed.assert_called_once_with(product, external_price=None, external_cost=None, was_created=False)


if __name__ == "__main__":
    unittest.main()
