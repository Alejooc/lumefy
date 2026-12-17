import asyncio
import uuid
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import AsyncMock

from sqlalchemy.dialects import postgresql

from app.api.v1.endpoints.pos import _compute_cash_sales_total, _compute_session_sales_breakdown
from app.models.sale import SaleStatus


class POSSessionTotalsTests(TestCase):
    def test_cash_drawer_total_ignores_voided_sales(self):
        db = SimpleNamespace(execute=AsyncMock(return_value=SimpleNamespace(scalar=lambda: 10.0)))

        total = asyncio.run(_compute_cash_sales_total(db, uuid.uuid4()))

        statement = db.execute.await_args.args[0]
        compiled = statement.compile(dialect=postgresql.dialect())
        self.assertEqual(total, 10.0)
        self.assertIn("sales.status !=", str(compiled))
        self.assertIn(SaleStatus.CANCELLED, compiled.params.values())

    def test_session_breakdown_ignores_voided_sales(self):
        row = SimpleNamespace(total_sales=10.0, cash_total=10.0, card_total=0.0, credit_total=0.0, tx_count=1)
        db = SimpleNamespace(execute=AsyncMock(return_value=SimpleNamespace(one=lambda: row)))

        totals = asyncio.run(_compute_session_sales_breakdown(db, uuid.uuid4()))

        statement = db.execute.await_args.args[0]
        compiled = statement.compile(dialect=postgresql.dialect())
        self.assertEqual(totals, (10.0, 10.0, 0.0, 0.0, 1))
        self.assertIn("sales.status !=", str(compiled))
        self.assertIn(SaleStatus.CANCELLED, compiled.params.values())
