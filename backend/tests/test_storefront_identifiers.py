from unittest.mock import AsyncMock
from uuid import uuid4

import pytest

from app.services.storefront_identifiers import (
    available_storefront_slug,
    available_storefront_subdomain,
    slugify_storefront,
)


def test_slugify_storefront_normalizes_accents_and_empty_names():
    assert slugify_storefront("  Café & Pan  ") == "cafe-pan"
    assert slugify_storefront("東京") == "tienda"
    assert len(slugify_storefront("x" * 80)) == 48


@pytest.mark.asyncio
async def test_available_slug_is_company_scoped_and_skips_collisions():
    db = type("DB", (), {"scalar": AsyncMock(side_effect=[uuid4(), uuid4(), None])})()
    company_id = uuid4()

    result = await available_storefront_slug(db, company_id, "Café")

    assert result == "cafe-3"
    assert db.scalar.await_count == 3
    for call in db.scalar.await_args_list:
        sql = str(call.args[0]).lower()
        assert "company_id" in sql
        assert "lower(" in sql


@pytest.mark.asyncio
async def test_available_subdomain_reserves_names_and_checks_global_collisions():
    db = type("DB", (), {"scalar": AsyncMock(side_effect=[uuid4(), None])})()

    result = await available_storefront_subdomain(db, "Admin")

    assert result == "admin-store-2"
    assert db.scalar.await_count == 2
    for call in db.scalar.await_args_list:
        sql = str(call.args[0]).lower()
        assert "subdomain is not null" in sql
        assert "company_id" not in sql
