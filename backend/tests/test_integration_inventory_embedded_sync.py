import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_inventory_embedded_sync import sync_embedded_inventory_rows


class EmbeddedInventorySyncTests(unittest.IsolatedAsyncioTestCase):
    async def test_writes_rows_counts_reserved_failures_and_reports_progress(self):
        first_product = object()
        second_product = object()
        rows = [
            {"product": first_product, "variant": None, "quantity": 4, "sku": "P-1"},
            {"product": second_product, "variant": "v-2", "quantity": 2, "sku": "V-2"},
        ]
        upsert = AsyncMock(side_effect=[True, False])
        record_error = Mock()
        report = AsyncMock()
        run = SimpleNamespace(items_failed=0)

        processed = await sync_embedded_inventory_rows(
            rows,
            run,
            upsert_inventory=upsert,
            record_error=record_error,
            report_processed=report,
        )

        self.assertEqual(processed, 2)
        self.assertEqual(run.items_failed, 1)
        self.assertEqual(upsert.await_args_list[0].args, (first_product, None, 4))
        self.assertEqual(upsert.await_args_list[1].args, (second_product, "v-2", 2))
        record_error.assert_called_once_with(run, "stock_below_reserved", sku="V-2", quantity=2)
        self.assertEqual([call.args[0] for call in report.await_args_list], [1, 2])

    async def test_empty_rows_do_not_report_or_fail(self):
        report = AsyncMock()
        run = SimpleNamespace(items_failed=0)
        result = await sync_embedded_inventory_rows(
            [], run, upsert_inventory=AsyncMock(), record_error=Mock(), report_processed=report,
        )
        self.assertEqual(result, 0)
        report.assert_not_awaited()
        self.assertEqual(run.items_failed, 0)


if __name__ == "__main__":
    unittest.main()
