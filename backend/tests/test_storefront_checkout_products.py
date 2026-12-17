import asyncio
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import event, text, update
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints import storefront  # register ORM relationships
from app.models.brand import Brand
from app.models.category import Category
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.integration import IntegrationRecordLink
from app.models.pricelist import PriceList
from app.models.pricelist_item import PriceListItem
from app.models.pricelist_source_rule import PriceListSourceRule
from app.models.storefront import PublishedProduct, Storefront, StoreCollection, StoreCollectionProduct
from app.models.storefront_promotion import StorefrontPromotion
from app.schemas.storefront import PublicCheckoutItemInput
from app.services import storefront_checkout_products as checkout


def test_checkout_products_resolve_variants_and_merge_lines(monkeypatch):
    published_id, product_id, variant_id, store_id = [uuid4() for _ in range(4)]
    variant = SimpleNamespace(id=variant_id, name="Azul", price=120, price_extra=0)
    product = SimpleNamespace(id=product_id, name="Silla", price=100, variants=[variant])
    published = SimpleNamespace(id=published_id, product_id=product_id, product=product,
                                slug="silla", price_override=None)
    result = Mock()
    result.scalars.return_value.all.return_value = [published]
    db = SimpleNamespace(execute=AsyncMock(return_value=result), scalar=AsyncMock(return_value=None))
    monkeypatch.setattr(checkout, "load_price_list_context", AsyncMock(return_value=None))
    monkeypatch.setattr(checkout, "resolve_product_pricing", lambda *_: None)
    monkeypatch.setattr(checkout, "load_storefront_buy_x_get_y_promotions", AsyncMock(return_value=[]))
    monkeypatch.setattr(checkout, "load_storefront_promotion_context",
                        AsyncMock(return_value=SimpleNamespace(by_published_product={})))
    monkeypatch.setattr(checkout, "apply_buy_x_get_y_promotions", AsyncMock())
    items = [PublicCheckoutItemInput(published_product_id=published_id, quantity=2),
             PublicCheckoutItemInput(published_product_id=published_id, quantity=1)]
    rows, subtotal = asyncio.run(checkout.load_checkout_products(db, store_id, items))
    assert len(rows) == 1
    assert (rows[0].variant_id, rows[0].quantity, rows[0].unit_price, subtotal) == (variant_id, 3, 120, 360)
    db.execute.assert_awaited_once()
    db.scalar.assert_awaited_once()

    product.variants.append(SimpleNamespace(id=uuid4(), name="Rojo"))
    with pytest.raises(HTTPException) as error:
        asyncio.run(checkout.load_checkout_products(db, store_id, items))
    assert error.value.status_code == 400


def test_checkout_removes_all_promotion_metadata_when_minimum_is_not_met(monkeypatch):
    published_id, product_id = uuid4(), uuid4()
    product = SimpleNamespace(id=product_id, name="Silla", price=100, variants=[])
    published = SimpleNamespace(id=published_id, product_id=product_id, product=product,
                                slug="silla", price_override=None)
    promotion = SimpleNamespace(id=uuid4(), name="Oferta", discount_type="PERCENT",
                                discount_value=10, minimum_requirement="QUANTITY", minimum_quantity=3)
    result = Mock()
    result.scalars.return_value.all.return_value = [published]
    db = SimpleNamespace(execute=AsyncMock(return_value=result), scalar=AsyncMock(return_value=None))
    monkeypatch.setattr(checkout, "load_price_list_context", AsyncMock(return_value=None))
    monkeypatch.setattr(checkout, "resolve_product_pricing", lambda *_: None)
    monkeypatch.setattr(checkout, "load_storefront_buy_x_get_y_promotions", AsyncMock(return_value=[]))
    monkeypatch.setattr(checkout, "load_storefront_promotion_context",
                        AsyncMock(return_value=SimpleNamespace(by_published_product={published_id: promotion})))
    monkeypatch.setattr(checkout, "promotion_cart_totals", AsyncMock(return_value=(90, 1)))
    monkeypatch.setattr(checkout, "apply_buy_x_get_y_promotions", AsyncMock())
    rows, total = asyncio.run(checkout.load_checkout_products(
        db, uuid4(), [PublicCheckoutItemInput(published_product_id=published_id, quantity=1)]))
    row = rows[0]
    assert total == row.unit_price == 100
    assert row.promotion_discount_amount == 0
    assert row.promotion_name is row.promotion_discount_type is row.promotion_discount_value is None
    assert row.promotion_discount_percent is None


def test_checkout_products_postgres_query_budget():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_postgres_checkout(url))


async def _postgres_checkout(url):
    schema = f"checkout_products_{uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company, store, category, brand = [uuid4() for _ in range(4)]
    products = [uuid4() for _ in range(3)]
    published = [uuid4() for _ in range(3)]
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.run_sync(PriceList.type.type.create)
            for model in (Storefront, PublishedProduct, Product, ProductVariant, Category, Brand, StorefrontPromotion,
                          StoreCollection, StoreCollectionProduct,
                          PriceList, PriceListItem, PriceListSourceRule, IntegrationRecordLink):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add(Storefront(id=store, name="Tienda", slug="tienda", company_id=company))
            db.add(Category(id=category, name="Categoría", company_id=company))
            db.add(Brand(id=brand, name="Marca", company_id=company))
            db.add_all([Product(id=id_, name=f"Producto {i}", price=100, category_id=category,
                                brand_id=brand, company_id=company) for i, id_ in enumerate(products)])
            db.add_all([PublishedProduct(id=id_, product_id=products[i], storefront_id=store,
                                        slug=f"producto-{i}", company_id=company) for i, id_ in enumerate(published)])
        queries = []
        def count_query(conn, cursor, statement, parameters, context, executemany):
            queries.append(statement)
        event.listen(engine.sync_engine, "before_cursor_execute", count_query)
        async with sessions() as db:
            rows, total = await checkout.load_checkout_products(db, store, [
                PublicCheckoutItemInput(published_product_id=published[0], quantity=2)])
            assert total == 200 and rows[0].product_id == products[0]
        single_count = len(queries)
        queries.clear()
        async with sessions() as db:
            rows, total = await checkout.load_checkout_products(db, store, [
                PublicCheckoutItemInput(published_product_id=id_, quantity=2) for id_ in published])
            assert total == 600 and len(rows) == 3
        assert len(queries) == single_count
        assert single_count == 8
        price_list = uuid4()
        async with sessions.begin() as db:
            db.add(PriceList(id=price_list, name="Lista", company_id=company))
            (await db.get(Storefront, store)).price_list_id = price_list
            db.add_all([PriceListItem(pricelist_id=price_list, product_id=id_, price=80, company_id=company)
                        for id_ in products])
            db.add_all([StorefrontPromotion(storefront_id=store, published_product_id=id_, name="Oferta",
                                            target_type="PRODUCT", discount_value=10, company_id=company)
                        for id_ in published])
        counts = []
        for selected in (published[:1], published):
            queries.clear()
            async with sessions() as db:
                rows, total = await checkout.load_checkout_products(db, store, [
                    PublicCheckoutItemInput(published_product_id=id_, quantity=2) for id_ in selected])
                assert all(row.unit_price == 72 for row in rows)
                assert total == 144 * len(selected)
            counts.append(len(queries))
        assert counts == [12, 12]
        async with sessions.begin() as db:
            db.add(StorefrontPromotion(
                storefront_id=store, published_product_id=published[0],
                name="Compra múltiple", target_type="PRODUCT", promotion_type="BUY_X_GET_Y",
                reward_target_type="PRODUCT", reward_published_product_id=published[0],
                combines_with_product=True, company_id=company,
            ))
        async with sessions() as db:
            rows, total = await checkout.load_checkout_products(db, store, [
                PublicCheckoutItemInput(published_product_id=published[0], quantity=2)])
            assert total == 72
            assert rows[0].promotion_name == "Oferta + Compra múltiple"

        collection = uuid4()
        async with sessions.begin() as db:
            await db.execute(update(StorefrontPromotion).values(is_enabled=False))
            db.add(StoreCollection(id=collection, storefront_id=store, name="Colección",
                                   slug="coleccion", company_id=company))
            db.add_all([StoreCollectionProduct(collection_id=collection, published_product_id=id_,
                                              company_id=company) for id_ in published])
            db.add(StorefrontPromotion(
                storefront_id=store, collection_id=collection, name="Colección",
                target_type="COLLECTION", discount_value=10, minimum_requirement="QUANTITY",
                minimum_quantity=3, company_id=company,
            ))
        collection_counts = []
        for selected, expected in ((published[:1], 160), (published, 432)):
            queries.clear()
            async with sessions() as db:
                rows, total = await checkout.load_checkout_products(db, store, [
                    PublicCheckoutItemInput(published_product_id=id_, quantity=2) for id_ in selected])
                assert total == expected
                assert all(bool(row.promotion_name) == (len(selected) == 3) for row in rows)
            collection_counts.append(len(queries))
        assert collection_counts == [14, 14]
        async with sessions.begin() as db:
            db.add(StorefrontPromotion(
                storefront_id=store, collection_id=collection, name="Oferta secundaria",
                target_type="COLLECTION", discount_value=5, priority=-1, company_id=company,
            ))
        async with sessions() as db:
            rows, total = await checkout.load_checkout_products(db, store, [
                PublicCheckoutItemInput(published_product_id=id_, quantity=2) for id_ in published])
            assert total == 432
            assert all(row.promotion_name == "Colección" for row in rows)

        foreign_store, foreign_collection = uuid4(), uuid4()
        async with sessions.begin() as db:
            await db.execute(update(StorefrontPromotion).values(is_enabled=False))
            db.add(Storefront(id=foreign_store, name="Otra tienda", slug="otra", company_id=uuid4()))
            db.add(StoreCollection(id=foreign_collection, storefront_id=foreign_store,
                                   name="Ajena", slug="ajena", company_id=uuid4()))
            db.add(StoreCollectionProduct(collection_id=foreign_collection,
                                          published_product_id=published[0], company_id=company))
            db.add(StorefrontPromotion(
                storefront_id=store, collection_id=foreign_collection, name="Ajena",
                target_type="COLLECTION", promotion_type="BUY_X_GET_Y",
                reward_target_type="PRODUCT", reward_published_product_id=published[0],
                combines_with_product=True, company_id=company,
            ))
        async with sessions() as db:
            rows, total = await checkout.load_checkout_products(db, store, [
                PublicCheckoutItemInput(published_product_id=published[0], quantity=2)])
            assert total == 160 and rows[0].promotion_name is None
        event.remove(engine.sync_engine, "before_cursor_execute", count_query)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()
