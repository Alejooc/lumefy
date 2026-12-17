import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_inventory_row_sync import sync_inventory_row


class IntegrationInventoryRowSyncTests(unittest.IsolatedAsyncioTestCase):
    async def test_missing_product_is_reported_without_attempting_snapshot(self):
        source = SimpleNamespace(company_id="tenant")
        run = SimpleNamespace(items_failed=0)
        record_error = Mock()
        upsert = AsyncMock()
        await sync_inventory_row(
            object(), source, run, {"sku": "S-1"}, {}, {}, {},
            normalize_row=Mock(return_value=SimpleNamespace(
                external_id="p-1", sku="S-1", variant_external_id=None, variant_sku=None, quantity=4,
            )),
            resolve_targets=AsyncMock(return_value=(None, None)),
            linked_product=AsyncMock(), linked_variant=AsyncMock(),
            upsert_inventory=upsert, record_error=record_error,
        )
        self.assertEqual(run.items_failed, 1)
        record_error.assert_called_once_with(run, "product_not_found", external_id="p-1", sku="S-1", variant_sku=None)
        upsert.assert_not_awaited()

    async def test_rejects_cross_company_target_before_quantity_write(self):
        source = SimpleNamespace(company_id="tenant")
        run = SimpleNamespace(items_failed=0)
        product = SimpleNamespace(company_id="foreign")
        record_error = Mock()
        upsert = AsyncMock()
        await sync_inventory_row(
            object(), source, run, {}, {}, {}, {},
            normalize_row=Mock(return_value=SimpleNamespace(
                external_id="p-2", sku="S-2", variant_external_id=None, variant_sku=None, quantity=2,
            )),
            resolve_targets=AsyncMock(return_value=(product, None)),
            linked_product=AsyncMock(), linked_variant=AsyncMock(),
            upsert_inventory=upsert, record_error=record_error,
        )
        self.assertEqual(run.items_failed, 1)
        record_error.assert_called_once_with(run, "company_mismatch", external_id="p-2", sku="S-2")
        upsert.assert_not_awaited()

    async def test_invalid_quantity_and_reserved_stock_are_reported(self):
        source = SimpleNamespace(company_id="tenant")
        product = SimpleNamespace(company_id="tenant")
        record_error = Mock()
        upsert = AsyncMock(return_value=False)
        run = SimpleNamespace(items_failed=0)
        normalize = Mock(return_value=SimpleNamespace(
            external_id="p-3", sku="S-3", variant_external_id="v-3", variant_sku="V-3", quantity=None,
        ))
        resolve = AsyncMock(return_value=(product, object()))
        await sync_inventory_row(
            object(), source, run, {}, {}, {}, {}, normalize_row=normalize, resolve_targets=resolve,
            linked_product=AsyncMock(), linked_variant=AsyncMock(), upsert_inventory=upsert,
            record_error=record_error,
        )
        record_error.assert_called_once_with(run, "quantity_invalid", external_id="p-3", sku="S-3")
        upsert.assert_not_awaited()

        run.items_failed = 0
        normalize.return_value.quantity = 6
        await sync_inventory_row(
            object(), source, run, {}, {}, {}, {}, normalize_row=normalize, resolve_targets=resolve,
            linked_product=AsyncMock(), linked_variant=AsyncMock(), upsert_inventory=upsert,
            record_error=record_error,
        )
        upsert.assert_awaited_once_with(product, resolve.return_value[1], 6)
        self.assertEqual(record_error.call_args.args[1], "stock_below_reserved")
        self.assertEqual(run.items_failed, 1)


if __name__ == "__main__":
    unittest.main()
