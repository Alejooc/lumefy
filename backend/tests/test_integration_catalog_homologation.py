from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
import uuid

import pytest

from app.services.integration_catalog_homologation import (
    CatalogHomologationError,
    homologate_external_product,
)


@pytest.mark.asyncio
async def test_homologation_creates_source_scoped_explicit_product_link():
    company_id = uuid.uuid4()
    product = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
    source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
    db = SimpleNamespace(scalar=AsyncMock(side_effect=[product, None]), add=Mock(), flush=AsyncMock())

    link = await homologate_external_product(
        db, source, external_id="42", external_sku="SKU-42", local_product_id=product.id
    )

    assert link.source_id == source.id
    assert link.entity_type == "product"
    assert link.external_id == "42"
    assert link.external_sku == "SKU-42"
    assert link.local_product_id == product.id
    db.add.assert_called_once_with(link)
    db.flush.assert_awaited_once()


@pytest.mark.asyncio
async def test_homologation_rejects_product_from_another_company():
    company_id = uuid.uuid4()
    source = SimpleNamespace(id=uuid.uuid4(), company_id=company_id)
    db = SimpleNamespace(scalar=AsyncMock(return_value=None), add=Mock(), flush=AsyncMock())

    with pytest.raises(CatalogHomologationError, match="no existe en esta empresa"):
        await homologate_external_product(
            db, source, external_id="42", external_sku="SKU-42", local_product_id=uuid.uuid4()
        )

    db.scalar.assert_awaited_once()
    db.add.assert_not_called()
    db.flush.assert_not_awaited()
