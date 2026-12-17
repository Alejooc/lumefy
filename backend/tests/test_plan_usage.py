import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

from fastapi import HTTPException

from app.api.v1.endpoints.companies import read_current_company_plan_usage


class PlanUsageTests(unittest.IsolatedAsyncioTestCase):
    async def test_returns_limits_and_tenant_scoped_resource_counts(self):
        company_id = uuid4()
        company = SimpleNamespace(plan="PRO")
        plan = SimpleNamespace(code="PRO", name="Profesional", limits={"users": 5, "products": 100})
        db = SimpleNamespace(
            execute=AsyncMock(
                side_effect=[
                    SimpleNamespace(scalar_one_or_none=lambda: company),
                    SimpleNamespace(scalar_one_or_none=lambda: plan),
                    *[SimpleNamespace(scalar=lambda count=count: count) for count in [2, 17, 1, 1, 3]],
                ]
            )
        )

        result = await read_current_company_plan_usage(
            db=db,
            current_user=SimpleNamespace(company_id=company_id),
        )

        self.assertEqual(result["plan_code"], "PRO")
        self.assertEqual(result["limits"], {"users": 5, "products": 100})
        self.assertEqual(
            result["usage"],
            {"users": 2, "products": 17, "branches": 1, "storefronts": 1, "apps": 3},
        )
        self.assertEqual(db.execute.await_count, 7)
        for query_call in db.execute.await_args_list[2:]:
            statement = query_call.args[0]
            self.assertIn("company_id", str(statement.whereclause))
            self.assertIn(company_id, statement.compile().params.values())

    async def test_rejects_users_without_a_company(self):
        db = SimpleNamespace(execute=AsyncMock())

        with self.assertRaises(HTTPException) as raised:
            await read_current_company_plan_usage(
                db=db,
                current_user=SimpleNamespace(company_id=None),
            )

        self.assertEqual(raised.exception.status_code, 404)
        db.execute.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
