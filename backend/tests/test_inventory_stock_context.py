import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from app.api.v1.endpoints.inventory import get_inventory_valuation, get_replenishment_suggestions


class InventoryStockContextTests(unittest.IsolatedAsyncioTestCase):
    async def test_replenishment_uses_available_stock_and_groups_by_branch_product(self):
        company_id = uuid4()
        branch_id = uuid4()
        warehouse_id = uuid4()
        db = SimpleNamespace(execute=AsyncMock(return_value=SimpleNamespace(all=lambda: [])))

        await get_replenishment_suggestions(
            db=db,
            branch_id=str(branch_id),
            warehouse_id=str(warehouse_id),
            current_user=SimpleNamespace(company_id=company_id),
        )

        statement = db.execute.await_args.args[0]
        rendered = str(statement).lower()
        self.assertIn("sum(inventory.quantity - inventory.reserved_quantity)", rendered)
        self.assertIn("group by products.id, branches.id", rendered)
        self.assertIn(str(warehouse_id), statement.compile().params.values())
        self.assertIn(company_id, statement.compile().params.values())

    async def test_valuation_scopes_join_to_selected_warehouse(self):
        warehouse_id = uuid4()
        db = SimpleNamespace(execute=AsyncMock(return_value=SimpleNamespace(all=lambda: [])))

        await get_inventory_valuation(
            db=db,
            warehouse_id=str(warehouse_id),
            current_user=SimpleNamespace(company_id=uuid4()),
        )

        statement = db.execute.await_args.args[0]
        self.assertIn("inventory.warehouse_id", str(statement))
        self.assertIn(str(warehouse_id), statement.compile().params.values())


if __name__ == "__main__":
    unittest.main()
