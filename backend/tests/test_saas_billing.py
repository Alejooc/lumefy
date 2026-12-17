import unittest
import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace

from pydantic import ValidationError

from app.api.v1.endpoints.admin import _billing_state, _saas_billing_payload_hash
from app.schemas.saas_billing import SaaSBillingRecordCreate


class SaaSBillingTests(unittest.TestCase):
    def test_billing_payload_hash_excludes_key_but_changes_with_charge_details(self):
        record = SaaSBillingRecordCreate(
            plan_code="PRO",
            period_start="2026-09-01T00:00:00Z",
            period_end="2026-10-01T00:00:00Z",
            amount="49.00",
        )
        retry = record.model_copy(update={"idempotency_key": uuid.uuid4()})
        changed = record.model_copy(update={"amount": Decimal("59.00")})

        self.assertEqual(_saas_billing_payload_hash(record), _saas_billing_payload_hash(retry))
        self.assertNotEqual(_saas_billing_payload_hash(record), _saas_billing_payload_hash(changed))
        changed_period = record.model_copy(update={"period_end": datetime(2026, 11, 1, tzinfo=timezone.utc)})
        changed_currency = record.model_copy(update={"currency": "COP"})
        self.assertNotEqual(_saas_billing_payload_hash(record), _saas_billing_payload_hash(changed_period))
        self.assertNotEqual(_saas_billing_payload_hash(record), _saas_billing_payload_hash(changed_currency))

    def test_billing_record_normalizes_plan_and_rejects_invalid_period(self):
        record = SaaSBillingRecordCreate(
            plan_code="pro",
            period_start="2026-09-01T00:00:00Z",
            period_end="2026-10-01T00:00:00Z",
            amount="49.00",
        )
        self.assertEqual(record.plan_code, "PRO")
        self.assertEqual(str(record.amount), "49.00")

        with self.assertRaises(ValidationError):
            SaaSBillingRecordCreate(
                plan_code="PRO",
                period_start="2026-10-01T00:00:00Z",
                period_end="2026-09-01T00:00:00Z",
                amount=49,
            )

        with self.assertRaises(ValidationError):
            SaaSBillingRecordCreate(
                plan_code="PRO",
                period_start="2026-09-01T00:00:00Z",
                period_end="2026-09-01T00:00:00Z",
                amount=49,
            )

    def test_billing_record_rejects_non_positive_amount(self):
        for amount in (Decimal("0"), Decimal("-0.01")):
            with self.subTest(amount=amount), self.assertRaises(ValidationError):
                SaaSBillingRecordCreate(
                    plan_code="PRO",
                    period_start="2026-09-01T00:00:00Z",
                    period_end="2026-10-01T00:00:00Z",
                    amount=amount,
                )

    def test_billing_portfolio_classifies_pending_overdue_and_due_soon(self):
        now = datetime.now(timezone.utc)
        self.assertEqual(
            _billing_state(
                valid_until=(now + timedelta(days=30)).isoformat(),
                latest_record=SimpleNamespace(status="PAID"),
                now=now,
            ),
            "PAID",
        )
        self.assertEqual(
            _billing_state(
                valid_until=(now + timedelta(days=30)).isoformat(),
                latest_record=SimpleNamespace(status="PENDING"),
                now=now,
            ),
            "PENDING",
        )
        self.assertEqual(
            _billing_state(
                valid_until=(now - timedelta(seconds=1)).isoformat(),
                latest_record=None,
                now=now,
            ),
            "OVERDUE",
        )
        self.assertEqual(
            _billing_state(
                valid_until=(now + timedelta(days=3)).isoformat(),
                latest_record=None,
                now=now,
            ),
            "DUE_SOON",
        )


if __name__ == "__main__":
    unittest.main()
