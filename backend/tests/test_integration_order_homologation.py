import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

from fastapi import HTTPException

from app.services.integration_orders import _resolve_order_line, retry_pending_order


class ExternalOrderHomologationTests(unittest.IsolatedAsyncioTestCase):
    async def test_retry_uses_fresh_detail_and_is_idempotent(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4(), is_active=True,
            configuration={"orders": {"mode": "inbound"}, "endpoints": {"orders": {"detail_path": "/orders/{id}"}}})
        link = SimpleNamespace(external_order_id="order-1", status="PENDING_MAPPING", sale_id=None)
        db = SimpleNamespace(scalar=AsyncMock(return_value=link), commit=AsyncMock())
        order = {"id": "order-1", "items": [{"sku": "SKU", "qty": 1}]}
        sale = SimpleNamespace(id=uuid.uuid4())
        with patch("app.services.integration_orders._endpoint_config", return_value={"detail_path": "/orders/{id}"}), \
             patch("app.services.integration_orders._fetch_order_detail", new=AsyncMock(return_value=order)) as fetch, \
             patch("app.services.integration_orders._resolve_fulfillment_context", new=AsyncMock(return_value=(1, 2, 3))), \
             patch("app.services.integration_orders._create_imported_sale", new=AsyncMock(return_value=sale)) as create:
            result = await retry_pending_order(db, source, uuid.uuid4())
            self.assertEqual(result.sale_id, sale.id)
            self.assertEqual(result.status, "IMPORTED")
            await retry_pending_order(db, source, uuid.uuid4())
            fetch.assert_awaited_once()
            create.assert_awaited_once()
            db.commit.assert_awaited_once()

    async def test_retry_rejects_changed_provider_order(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4(), is_active=True,
            configuration={"orders": {"mode": "inbound"}})
        link = SimpleNamespace(external_order_id="order-1", status="PENDING_MAPPING", sale_id=None)
        db = SimpleNamespace(scalar=AsyncMock(return_value=link))
        with patch("app.services.integration_orders._endpoint_config", return_value={"detail_path": "/orders/{id}"}), \
             patch("app.services.integration_orders._fetch_order_detail", new=AsyncMock(return_value={"id": "order-2"})):
            with self.assertRaises(HTTPException) as error:
                await retry_pending_order(db, source, uuid.uuid4())
            self.assertEqual(error.exception.status_code, 502)

    async def test_matching_local_sku_without_source_link_stays_unmapped(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        empty = Mock()
        empty.scalars.return_value.all.return_value = []
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), execute=AsyncMock(return_value=empty), get=AsyncMock())

        product, variant = await _resolve_order_line(
            db, source, {"sku": "REUSED-42"}, {"item_sku": "sku"},
        )

        self.assertIsNone(product)
        self.assertIsNone(variant)
        db.scalar.assert_not_awaited()
        db.execute.assert_awaited_once()
        db.get.assert_not_awaited()

    async def test_explicit_source_link_resolves_only_tenant_local_product(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        product = SimpleNamespace(id=uuid.uuid4(), company_id=source.company_id)
        link = SimpleNamespace(local_product_id=product.id, local_variant_id=None)
        rows = Mock()
        rows.scalars.return_value.all.return_value = [link]
        db = SimpleNamespace(scalar=AsyncMock(), execute=AsyncMock(return_value=rows), get=AsyncMock(return_value=product))

        resolved_product, variant = await _resolve_order_line(
            db, source, {"sku": "PROVIDER-SKU"}, {"item_sku": "sku"},
        )

        self.assertIs(resolved_product, product)
        self.assertIsNone(variant)
        db.execute.assert_awaited_once()

    async def test_ambiguous_provider_sku_stays_pending(self):
        source = SimpleNamespace(id=uuid.uuid4(), company_id=uuid.uuid4())
        first = SimpleNamespace(local_product_id=uuid.uuid4(), local_variant_id=None)
        second = SimpleNamespace(local_product_id=uuid.uuid4(), local_variant_id=None)
        rows = Mock()
        rows.scalars.return_value.all.return_value = [first, second]
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), execute=AsyncMock(return_value=rows), get=AsyncMock())

        product, variant = await _resolve_order_line(
            db, source, {"sku": "DUPLICATED-SKU"}, {"item_sku": "sku"},
        )

        self.assertIsNone(product)
        self.assertIsNone(variant)
        db.get.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
