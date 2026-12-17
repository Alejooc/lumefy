import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock
import uuid

from app.services.storefront_checkout_orders import (
    find_idempotent_checkout_order,
    lock_storefront_checkout_order_for_payment,
)


class StorefrontCheckoutOrderTests(unittest.IsolatedAsyncioTestCase):
    async def test_lookup_scopes_active_replay_to_store_and_preloads_sale(self):
        storefront_id = uuid.uuid4()
        order = SimpleNamespace(sale=SimpleNamespace(id=uuid.uuid4()))
        scalars = SimpleNamespace(first=lambda: order)
        db = SimpleNamespace(execute=AsyncMock(return_value=SimpleNamespace(scalars=lambda: scalars)))

        result = await find_idempotent_checkout_order(db, storefront_id, "retry-1")

        self.assertIs(result, order)
        statement = db.execute.await_args.args[0]
        rendered = str(statement).lower()
        self.assertIn("storefront_orders.storefront_id", rendered)
        self.assertIn("storefront_orders.idempotency_key", rendered)
        self.assertIn("storefront_orders.is_active", rendered)
        self.assertEqual(db.execute.await_count, 1)
        self.assertEqual(len(statement._with_options), 1)

    async def test_lookup_returns_none_for_new_key(self):
        db = SimpleNamespace(
            execute=AsyncMock(return_value=SimpleNamespace(scalars=lambda: SimpleNamespace(first=lambda: None)))
        )

        result = await find_idempotent_checkout_order(db, uuid.uuid4(), "new-key")

        self.assertIsNone(result)

    async def test_payment_lookup_scopes_active_order_and_requests_row_lock(self):
        storefront_id = uuid.uuid4()
        sale_id = uuid.uuid4()
        order = SimpleNamespace(sale=SimpleNamespace(items=[]))
        db = SimpleNamespace(
            execute=AsyncMock(return_value=SimpleNamespace(scalars=lambda: SimpleNamespace(first=lambda: order)))
        )

        result = await lock_storefront_checkout_order_for_payment(db, storefront_id, sale_id)

        self.assertIs(result, order)
        statement = db.execute.await_args.args[0]
        rendered = str(statement).lower()
        self.assertIn("storefront_orders.storefront_id", rendered)
        self.assertIn("storefront_orders.sale_id", rendered)
        self.assertIn("storefront_orders.is_active", rendered)
        self.assertIsNotNone(statement._for_update_arg)
        self.assertEqual(len(statement._with_options), 2)


if __name__ == "__main__":
    unittest.main()
