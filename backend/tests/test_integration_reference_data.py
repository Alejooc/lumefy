import unittest
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.services.integration_reference_data import sync_brand, sync_supplier
from app.services.integration_values import as_text
from app.services.integration_service import _sync_category


class SourceScopedReferenceTests(unittest.IsolatedAsyncioTestCase):
    async def test_catalog_category_adapter_accepts_normalizer_and_reuses_category(self):
        source = SimpleNamespace(company_id=uuid.uuid4())
        category = SimpleNamespace(id=uuid.uuid4())
        result = Mock()
        result.scalars.return_value.first.return_value = category
        db = SimpleNamespace(execute=AsyncMock(return_value=result), add=Mock(), flush=AsyncMock())

        resolved = await _sync_category(db, source, "  Ropa de cama  ")

        self.assertEqual(resolved, category.id)
        db.execute.assert_awaited_once()
        db.add.assert_not_called()
        self.assertIsNone(await _sync_category(db, source, " "))

    async def test_same_external_supplier_id_creates_separate_source_links(self):
        company_id = uuid.uuid4()
        source_a = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, provider_key="custom_rest")
        source_b = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, provider_key="custom_rest")
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), add=Mock(), flush=AsyncMock())

        supplier_a = await sync_supplier(db, source_a, "42", "Norte", as_text=as_text)
        supplier_b = await sync_supplier(db, source_b, "42", "Sur", as_text=as_text)

        self.assertNotEqual(supplier_a.id, supplier_b.id)
        links = [call.args[0] for call in db.add.call_args_list if call.args[0].__class__.__name__ == "IntegrationRecordLink"]
        self.assertEqual([(link.source_id, link.external_id, link.local_supplier_id) for link in links], [
            (source_a.id, "42", supplier_a.id), (source_b.id, "42", supplier_b.id),
        ])

    async def test_legacy_eleganthome_supplier_is_persisted_as_source_link(self):
        company_id = uuid.uuid4()
        source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, provider_key="eleganthome")
        supplier = SimpleNamespace(id=uuid.uuid4(), company_id=company_id, external_id="42", name="Legacy")
        result = Mock()
        result.scalars.return_value.first.return_value = supplier
        db = SimpleNamespace(
            scalar=AsyncMock(return_value=None), execute=AsyncMock(return_value=result),
            add=Mock(), flush=AsyncMock(),
        )

        resolved = await sync_supplier(db, source, "42", "Legacy", as_text=as_text)

        self.assertIs(resolved, supplier)
        link = db.add.call_args.args[0]
        self.assertEqual((link.source_id, link.local_supplier_id), (source.id, supplier.id))

    async def test_same_brand_id_from_two_sources_is_not_implicitly_merged(self):
        company_id = uuid.uuid4()
        source_a = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
        source_b = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
        db = SimpleNamespace(scalar=AsyncMock(return_value=None), add=Mock(), flush=AsyncMock())

        brand_a = await sync_brand(db, source_a, "42", "Azul", as_text=as_text)
        brand_b = await sync_brand(db, source_b, "42", "Azul", as_text=as_text)

        self.assertNotEqual(brand_a.id, brand_b.id)
        links = [call.args[0] for call in db.add.call_args_list if call.args[0].__class__.__name__ == "IntegrationRecordLink"]
        self.assertEqual({link.source_id for link in links}, {source_a.id, source_b.id})


if __name__ == "__main__":
    unittest.main()
