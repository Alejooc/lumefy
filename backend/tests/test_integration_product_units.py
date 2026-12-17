import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.services.integration_field_map import mapped_value
from app.services.integration_product_units import apply_product_units


class IntegrationProductUnitTests(unittest.IsolatedAsyncioTestCase):
    async def test_resolves_sales_and_purchase_units(self):
        db = object()
        source = object()
        product = SimpleNamespace(unit_of_measure_id=None, purchase_uom_id=None)
        sales_unit = SimpleNamespace(id="unit-sales")
        purchase_unit = SimpleNamespace(id="unit-purchase")
        sync_unit = AsyncMock(side_effect=[sales_unit, purchase_unit])

        await apply_product_units(
            db, source, product,
            {"uom": "piece", "purchase_unit_name": "box"}, {},
            mapped=mapped_value,
            sync_unit=sync_unit,
        )

        self.assertEqual((product.unit_of_measure_id, product.purchase_uom_id),
                         ("unit-sales", "unit-purchase"))
        self.assertEqual(sync_unit.await_args_list[0].args, (db, source, "piece"))
        self.assertEqual(sync_unit.await_args_list[1].args, (db, source, "box"))

    async def test_missing_unit_values_preserve_existing_relations(self):
        product = SimpleNamespace(unit_of_measure_id="old-sales", purchase_uom_id="old-purchase")
        sync_unit = AsyncMock(return_value=None)
        await apply_product_units(
            object(), object(), product, {}, {}, mapped=mapped_value, sync_unit=sync_unit,
        )
        self.assertEqual((product.unit_of_measure_id, product.purchase_uom_id),
                         ("old-sales", "old-purchase"))


if __name__ == "__main__":
    unittest.main()
