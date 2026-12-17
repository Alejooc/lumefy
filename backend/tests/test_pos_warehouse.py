import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from app.api.v1.endpoints.pos import _get_pos_warehouse


class POSWarehouseResolutionTests(unittest.IsolatedAsyncioTestCase):
    async def test_resolves_active_warehouse_within_branch_and_company_preferring_default(self):
        company_id = uuid4()
        branch_id = uuid4()
        warehouse = SimpleNamespace(id=uuid4())
        result = SimpleNamespace(scalars=lambda: SimpleNamespace(first=lambda: warehouse))
        db = SimpleNamespace(execute=AsyncMock(return_value=result))

        resolved = await _get_pos_warehouse(db, branch_id, company_id)

        self.assertIs(resolved, warehouse)
        db.execute.assert_awaited_once()
        statement = db.execute.await_args.args[0]
        self.assertIn("warehouses.branch_id", str(statement.whereclause))
        self.assertIn("warehouses.company_id", str(statement.whereclause))
        self.assertIn("warehouses.is_active", str(statement.whereclause))
        self.assertIn(branch_id, statement.compile().params.values())
        self.assertIn(company_id, statement.compile().params.values())
        self.assertIn("is_default DESC", str(statement))


if __name__ == "__main__":
    unittest.main()
