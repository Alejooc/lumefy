"""Bounded price-list query count with a synthetic thousand-product catalog."""
import asyncio
import os
from datetime import datetime, timedelta, timezone
from time import perf_counter
from uuid import uuid4

import pytest
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.models.integration import IntegrationProductPrice, IntegrationRecordLink, IntegrationSource
from app.models.pricelist import PriceList, PriceListType
from app.models.pricelist_item import PriceListItem
from app.models.pricelist_source_rule import PriceListSourceRule
from app.services.pricing import load_price_list_context


def test_large_price_catalog_uses_bounded_queries():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(exercise(url))


async def exercise(url):
    schema = "price_scale_" + uuid4().hex
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    statements = []

    @event.listens_for(engine.sync_engine, "before_cursor_execute")
    def count(_conn, _cursor, statement, _params, _context, _many):
        statements.append(statement)

    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.run_sync(lambda sync: PriceList.__table__.c.type.type.dialect_impl(sync.dialect).create(sync, checkfirst=True))
            for model in (IntegrationSource, PriceList, PriceListItem, PriceListSourceRule,
                          IntegrationRecordLink, IntegrationProductPrice):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        company = uuid4()
        products = [uuid4() for _ in range(1000)]
        async with sessions() as db:
            source = IntegrationSource(company_id=company, name="Fuente QA", base_url="https://example.test",
                                     configuration={"price_max_age_minutes": 30}, credentials={})
            db.add(source)
            await db.flush()
            listing = PriceList(company_id=company, name="Lista QA", type=PriceListType.SALE, currency="COP")
            db.add(listing)
            await db.flush()
            db.add(PriceListSourceRule(company_id=company, pricelist_id=listing.id, source_id=source.id))
            now = datetime.now(timezone.utc).replace(tzinfo=None)
            db.add_all(IntegrationProductPrice(company_id=company, source_id=source.id, product_id=product,
                external_id=str(product), external_price=10, currency="COP", synced_at=now -
                (timedelta(hours=2) if index % 2 else timedelta(minutes=1))) for index, product in enumerate(products))
            await db.commit()
            statements.clear()
            start = perf_counter()
            context = await load_price_list_context(db, listing.id, products, company)
            elapsed = perf_counter() - start
            assert len(context.external_by_source[source.id]) == 500
            assert len(statements) <= 5
            print(f"price_catalog_products=1000 queries={len(statements)} seconds={elapsed:.3f}")
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
