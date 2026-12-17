import unittest
from datetime import datetime, timedelta, timezone

from types import SimpleNamespace
from unittest.mock import AsyncMock

from app.core.plan_limits import PlanLimitChecker, resource_count_statement, subscription_access_state
from app.models.product import Product
from app.models.company_app_install import CompanyAppInstall


class SubscriptionPolicyTests(unittest.TestCase):
    def test_quota_count_excludes_inactive_base_resources_but_counts_app_installs(self):
        company_id = "tenant-id"
        product_sql = str(resource_count_statement(Product, company_id))
        app_sql = str(resource_count_statement(CompanyAppInstall, company_id))

        self.assertIn("products.is_active IS true", product_sql)
        self.assertNotIn("company_app_installs.is_active", app_sql)

    def test_active_and_past_due_are_allowed_only_before_expiry(self):
        now = datetime(2026, 9, 5, tzinfo=timezone.utc)
        future = (now + timedelta(days=1)).isoformat()
        self.assertEqual(
            subscription_access_state(
                is_active=True,
                subscription_status="ACTIVE",
                valid_until=future,
                now=now,
            ),
            "ACTIVE",
        )
        self.assertEqual(
            subscription_access_state(
                is_active=True,
                subscription_status="PAST_DUE",
                valid_until=future,
                now=now,
            ),
            "PAST_DUE",
        )
        self.assertEqual(
            subscription_access_state(
                is_active=True,
                subscription_status="PAST_DUE",
                valid_until=(now - timedelta(seconds=1)).isoformat(),
                now=now,
            ),
            "EXPIRED",
        )

    def test_suspended_cancelled_unknown_and_disabled_are_blocked(self):
        now = datetime(2026, 9, 5, tzinfo=timezone.utc)
        for subscription_status in ("SUSPENDED", "CANCELED", "UNKNOWN"):
            with self.subTest(subscription_status=subscription_status):
                self.assertEqual(
                    subscription_access_state(
                        is_active=True,
                        subscription_status=subscription_status,
                        valid_until=None,
                        now=now,
                    ),
                    "SUSPENDED",
                )
        self.assertEqual(
            subscription_access_state(
                is_active=False,
                subscription_status="ACTIVE",
                valid_until=None,
                now=now,
            ),
            "DISABLED",
        )

    def test_malformed_expiry_fails_closed(self):
        self.assertEqual(
            subscription_access_state(
                is_active=True,
                subscription_status="ACTIVE",
                valid_until="not-a-date",
            ),
            "INVALID_EXPIRY",
        )

    def test_date_only_expiry_remains_valid_through_that_day(self):
        self.assertEqual(
            subscription_access_state(
                is_active=True,
                subscription_status="ACTIVE",
                valid_until="2026-09-05",
                now=datetime(2026, 9, 5, 12, tzinfo=timezone.utc),
            ),
            "ACTIVE",
        )

    def test_quota_check_locks_tenant_company_row(self):
        from sqlalchemy.dialects import postgresql

        company_id = "tenant-id"
        company = SimpleNamespace(
            is_active=True,
            subscription_status="ACTIVE",
            valid_until=None,
            plan="PRO",
        )
        plan = SimpleNamespace(limits={"products": 3})
        db = SimpleNamespace(
            execute=AsyncMock(side_effect=[
                SimpleNamespace(scalar_one_or_none=lambda: company),
                SimpleNamespace(scalar_one_or_none=lambda: plan),
                SimpleNamespace(scalar=lambda: 0),
            ])
        )

        import asyncio
        asyncio.run(
            PlanLimitChecker(resource="products", count_model=Product)(
                user=SimpleNamespace(is_superuser=False, company_id=company_id),
                db=db,
            )
        )

        sql = str(db.execute.await_args_list[0].args[0].compile(dialect=postgresql.dialect()))
        self.assertIn("FOR UPDATE", sql)

    def test_malformed_quota_fails_with_billing_error_instead_of_value_error(self):
        import asyncio
        from fastapi import HTTPException

        company = SimpleNamespace(
            is_active=True,
            subscription_status="ACTIVE",
            valid_until=None,
            plan="PRO",
        )
        plan = SimpleNamespace(limits={"products": "unlimited-ish"})
        db = SimpleNamespace(execute=AsyncMock(side_effect=[
            SimpleNamespace(scalar_one_or_none=lambda: company),
            SimpleNamespace(scalar_one_or_none=lambda: plan),
        ]))

        with self.assertRaises(HTTPException) as raised:
            asyncio.run(PlanLimitChecker(resource="products", count_model=Product).capacity_remaining(
                SimpleNamespace(is_superuser=False, company_id="tenant-id"), db
            ))

        self.assertEqual(raised.exception.status_code, 402)
        self.assertIn("mal configurada", raised.exception.detail)
        self.assertEqual(db.execute.await_count, 2)


if __name__ == "__main__":
    unittest.main()
