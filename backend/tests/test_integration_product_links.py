import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_product_links import resolve_linked_product, resolve_linked_variant


class IntegrationProductLinkTests(unittest.IsolatedAsyncioTestCase):
    async def test_foreign_company_product_link_is_not_resolved(self):
        tenant_id = uuid.uuid4()
        foreign_tenant_id = uuid.uuid4()
        source = SimpleNamespace(id=uuid.uuid4(), company_id=tenant_id)
        product = SimpleNamespace(id=uuid.uuid4(), company_id=foreign_tenant_id)
        link = SimpleNamespace(local_product_id=product.id)
        db = SimpleNamespace(get=AsyncMock(return_value=product))

        result = await resolve_linked_product(
            db,
            source,
            "provider-product",
            None,
            find_link=AsyncMock(return_value=link),
            find_link_by_sku=AsyncMock(return_value=None),
        )

        self.assertIsNone(result)

    async def test_foreign_company_variant_link_is_not_resolved(self):
        tenant_id = uuid.uuid4()
        foreign_tenant_id = uuid.uuid4()
        source = SimpleNamespace(id=uuid.uuid4(), company_id=tenant_id)
        variant = SimpleNamespace(id=uuid.uuid4(), company_id=foreign_tenant_id)
        link = SimpleNamespace(local_variant_id=variant.id)
        db = SimpleNamespace(get=AsyncMock(return_value=variant))

        result = await resolve_linked_variant(
            db,
            source,
            "provider-variant",
            None,
            find_link=AsyncMock(return_value=link),
            find_link_by_sku=AsyncMock(return_value=None),
        )

        self.assertIsNone(result)

    async def test_matching_company_sku_without_source_link_is_not_homologated(self):
        tenant_id = uuid.uuid4()
        source = SimpleNamespace(id=uuid.uuid4(), company_id=tenant_id)
        result_rows = Mock()
        result_rows.scalars.return_value.first.return_value = None
        db = SimpleNamespace(get=AsyncMock(return_value=None), execute=AsyncMock(return_value=result_rows))

        result = await resolve_linked_product(
            db,
            source,
            None,
            "SKU-1",
            find_link=AsyncMock(return_value=None),
            find_link_by_sku=AsyncMock(return_value=None),
        )

        self.assertIsNone(result)
        db.execute.assert_not_awaited()


if __name__ == "__main__":
    unittest.main()
