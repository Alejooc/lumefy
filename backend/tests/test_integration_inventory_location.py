import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_inventory_location import resolve_inventory_location


class IntegrationInventoryLocationTests(unittest.IsolatedAsyncioTestCase):
    async def test_configured_location_queries_stay_within_company_and_branch(self):
        company_id = uuid.uuid4()
        branch_id = uuid.uuid4()
        warehouse_id = uuid.uuid4()
        branch = SimpleNamespace(id=branch_id)
        warehouse = SimpleNamespace(id=warehouse_id)
        branch_rows = Mock()
        branch_rows.scalars.return_value.first.return_value = branch
        warehouse_rows = Mock()
        warehouse_rows.scalars.return_value.first.return_value = warehouse
        db = SimpleNamespace(execute=AsyncMock(side_effect=[branch_rows, warehouse_rows]))
        source = SimpleNamespace(
            company_id=company_id,
            configuration={"inventory_branch_id": str(branch_id), "inventory_warehouse_id": str(warehouse_id)},
        )

        result = await resolve_inventory_location(db, source)

        self.assertEqual(result, (branch, warehouse))
        branch_statement = db.execute.await_args_list[0].args[0]
        warehouse_statement = db.execute.await_args_list[1].args[0]
        self.assertIn(company_id, branch_statement.compile().params.values())
        self.assertIn(str(branch_id), branch_statement.compile().params.values())
        self.assertIn(branch_id, warehouse_statement.compile().params.values())
        self.assertIn(str(warehouse_id), warehouse_statement.compile().params.values())

    async def test_missing_branch_does_not_query_a_warehouse(self):
        branch_rows = Mock()
        branch_rows.scalars.return_value.first.return_value = None
        db = SimpleNamespace(execute=AsyncMock(return_value=branch_rows))
        source = SimpleNamespace(company_id=uuid.uuid4(), configuration={})

        result = await resolve_inventory_location(db, source)

        self.assertEqual(result, (None, None))
        db.execute.assert_awaited_once()


if __name__ == "__main__":
    unittest.main()
