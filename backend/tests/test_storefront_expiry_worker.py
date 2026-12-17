import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch
from uuid import uuid4

from app.models.sale import SaleStatus
from app.workers import storefront_order_expiry_worker as worker


class _Result:
    def __init__(self, orders):
        self.orders = orders

    def scalars(self):
        return self

    def unique(self):
        return self

    def all(self):
        return self.orders


class _Database:
    def __init__(self, orders):
        self.orders = orders
        self.execute = AsyncMock(return_value=_Result(orders))
        self.commit = AsyncMock()
        self.added = []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_args):
        return False

    def add(self, entity):
        self.added.append(entity)


class StorefrontExpiryWorkerTests(unittest.IsolatedAsyncioTestCase):
    def _order(self, *, deadline, status=SaleStatus.CONFIRMED, payment_status="pending"):
        sale = SimpleNamespace(id=uuid4(), company_id=uuid4(), status=status)
        return SimpleNamespace(
            id=uuid4(),
            sale=sale,
            storefront=SimpleNamespace(),
            is_active=True,
            payment_status=payment_status,
            quote_resume_required=payment_status == "quoted",
            payment_provider="PAYU",
            payment_pending_until=deadline,
            created_at=datetime(2026, 1, 1, tzinfo=timezone.utc),
        )

    async def test_expired_order_releases_reservation_and_commits_before_notification(self):
        now = datetime(2026, 10, 6, tzinfo=timezone.utc)
        order = self._order(deadline=now - timedelta(seconds=1))
        db = _Database([order])
        notification_observed_committed_state = []

        async def cancel_sale(_db, sale):
            sale.status = SaleStatus.CANCELLED
            return True

        async def notify(_order):
            notification_observed_committed_state.append(db.commit.await_count == 1)

        with (
            patch.object(worker, "SessionLocal", return_value=db),
            patch(
                "app.api.v1.endpoints.storefront._cancel_storefront_sale_and_release_reservation",
                new=AsyncMock(side_effect=cancel_sale),
            ) as release,
            patch("app.api.v1.endpoints.storefront._send_storefront_payment_status_email", new=notify),
            patch("app.core.audit.log_sale_event", new=AsyncMock()) as audit,
        ):
            expired = await worker.expire_pending_storefront_orders(now=now)

        self.assertEqual(expired, 1)
        self.assertEqual(order.payment_status, "expired")
        self.assertEqual(order.sale.status, SaleStatus.CANCELLED)
        release.assert_awaited_once_with(db, order.sale)
        audit.assert_awaited_once()
        db.commit.assert_awaited_once()
        self.assertEqual(db.added, [order])
        self.assertEqual(notification_observed_committed_state, [True])

    async def test_unexpired_order_keeps_its_reservation_and_pending_status(self):
        now = datetime(2026, 10, 6, tzinfo=timezone.utc)
        order = self._order(deadline=now + timedelta(seconds=1))
        db = _Database([order])

        with (
            patch.object(worker, "SessionLocal", return_value=db),
            patch(
                "app.api.v1.endpoints.storefront._cancel_storefront_sale_and_release_reservation",
                new=AsyncMock(return_value=True),
            ) as release,
            patch(
                "app.api.v1.endpoints.storefront._send_storefront_payment_status_email",
                new=AsyncMock(),
            ) as notify,
            patch("app.core.audit.log_sale_event", new=AsyncMock()),
        ):
            expired = await worker.expire_pending_storefront_orders(now=now)

        self.assertEqual(expired, 0)
        self.assertEqual(order.payment_status, "pending")
        release.assert_not_awaited()
        notify.assert_not_awaited()
        db.commit.assert_awaited_once()

    async def test_expired_shipping_quote_is_closed_and_its_resume_link_revoked(self):
        now = datetime(2026, 10, 7, tzinfo=timezone.utc)
        order = self._order(deadline=now - timedelta(seconds=1), status=SaleStatus.QUOTE, payment_status="quoted")
        db = _Database([order])

        async def cancel_quote(_db, sale):
            sale.status = SaleStatus.CANCELLED
            return True

        with (
            patch.object(worker, "SessionLocal", return_value=db),
            patch("app.api.v1.endpoints.storefront._cancel_storefront_sale_and_release_reservation", new=AsyncMock(side_effect=cancel_quote)),
            patch("app.api.v1.endpoints.storefront._send_storefront_payment_status_email", new=AsyncMock()),
            patch("app.core.audit.log_sale_event", new=AsyncMock()),
        ):
            expired = await worker.expire_pending_storefront_orders(now=now)

        self.assertEqual(expired, 1)
        self.assertEqual(order.payment_status, "expired")
        self.assertFalse(order.quote_resume_required)


if __name__ == "__main__":
    unittest.main()
