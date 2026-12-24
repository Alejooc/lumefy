"""PostgreSQL coverage for store-side freight quote pricing and resume links."""

import asyncio
import os
import uuid
from unittest.mock import AsyncMock
from types import SimpleNamespace
from html import unescape
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.schema import CreateTable

from app.api.v1.endpoints.storefront import (
    _validate_shipping_quote_resume_token,
    quote_storefront_shipping,
)
from app.core.config import settings
from app.models.audit import AuditLog
from app.models.sale import Payment, Sale, SaleStatus
from app.models.storefront import StorePaymentGateway, Storefront, StorefrontDomain, StorefrontOrder
from app.schemas.storefront import StorefrontShippingQuoteRequest


def test_postgres_shipping_quote_recalculates_and_creates_a_scoped_resume_link():
    asyncio.run(_run_quote_scenarios())


async def _run_quote_scenarios():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")

    schema = f"storefront_quote_{uuid.uuid4().hex}"
    admin = create_async_engine(url)
    try:
        async with admin.begin() as connection:
            await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    finally:
        await admin.dispose()

    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company_id, actor_id = uuid.uuid4(), uuid.uuid4()
    storefront_id, sale_id, order_id = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    try:
        tables = (
            Storefront.__table__, StorefrontDomain.__table__, StorePaymentGateway.__table__,
            Sale.__table__, StorefrontOrder.__table__, Payment.__table__, AuditLog.__table__,
        )
        async with engine.begin() as connection:
            await connection.run_sync(
                lambda sync: Sale.__table__.c.status.type.create(sync, checkfirst=True)
            )
            for table in tables:
                await connection.run_sync(
                    lambda sync, table=table: sync.execute(
                        CreateTable(table, include_foreign_key_constraints=set())
                    )
                )

        async with sessions() as db:
            storefront = Storefront(
                id=storefront_id,
                company_id=company_id,
                name="Quote test",
                slug=f"quote-{storefront_id.hex[:8]}",
                subdomain="quote-test",
                is_enabled=True,
                theme_key="modern",
                theme_settings={},
                checkout_settings={"tax_rate": 19, "tax_shipping": True},
                seo_settings={},
                currency="COP",
                language="es",
            )
            sale = Sale(
                id=sale_id,
                company_id=company_id,
                branch_id=uuid.uuid4(),
                user_id=actor_id,
                origin_channel="STOREFRONT",
                status=SaleStatus.QUOTE,
                subtotal=50000,
                tax=0,
                discount=0,
                shipping_cost=0,
                total=50000,
            )
            order = StorefrontOrder(
                id=order_id,
                company_id=company_id,
                storefront_id=storefront_id,
                sale_id=sale_id,
                customer_name="Synthetic customer",
                customer_email="customer@example.test",
                shipping_line1="Calle 1",
                shipping_city="Bogotá",
                payment_provider="manual_transfer",
                payment_status="shipping_quote_required",
                currency="COP",
                shipping_quote_required=True,
            )
            db.add_all((storefront, sale, order))
            await db.commit()
            actor = SimpleNamespace(company_id=company_id, id=actor_id)
            request = StorefrontShippingQuoteRequest(
                shipping_amount=4500,
                note="Flete confirmado con transportador de prueba.",
            )

            email_sender = AsyncMock()
            with patch.object(settings, "PLATFORM_STOREFRONT_DOMAIN", "stores.example.test"), \
                    patch("app.api.v1.endpoints.storefront.EmailService.send_email", email_sender):
                result = await quote_storefront_shipping(sale_id, request, db, actor)

            assert result["shipping"] == 4500
            assert result["tax"] == 10355
            assert result["total"] == 64855
            assert result["payment_status"] == "quoted"
            assert result["notification_attempted"] is True
            email_sender.assert_awaited_once()
            assert "Continuar con el pago" in email_sender.await_args.args[2]
            assert result["resume_url"] in unescape(email_sender.await_args.args[2])
            assert result["resume_expires_at"]
            assert "quote-test.stores.example.test" in result["resume_url"]
            params = parse_qs(urlsplit(result["resume_url"]).query)
            assert params["order_id"] == [str(sale_id)]
            assert params["storefront_id"] == [str(storefront_id)]
            assert params["resume_quote"] == ["1"]
            assert not ({"total", "order_code", "status", "payment_status", "quote_resume_token"} & params.keys())
            assert "quote_resume_token" not in params
            fragment = parse_qs(urlsplit(result["resume_url"]).fragment)
            token = fragment["quote_resume_token"][0]
            _validate_shipping_quote_resume_token(token, order, sale)
            with pytest.raises(HTTPException) as invalid_token:
                _validate_shipping_quote_resume_token("invalid", order, sale)
            assert invalid_token.value.status_code == 403

            assert sale.status == SaleStatus.QUOTE
            assert order.shipping_quote_required is False
            assert order.quote_resume_required is True
            assert await db.scalar(select(func.count()).select_from(Payment)) == 1
            with pytest.raises(HTTPException) as duplicate_quote:
                await quote_storefront_shipping(sale_id, request, db, actor)
            assert duplicate_quote.value.status_code == 409

            other_actor = SimpleNamespace(company_id=uuid.uuid4(), id=uuid.uuid4())
            with pytest.raises(HTTPException) as wrong_tenant:
                await quote_storefront_shipping(sale_id, request, db, other_actor)
            assert wrong_tenant.value.status_code == 404
    finally:
        await engine.dispose()
        cleanup = create_async_engine(url)
        try:
            async with cleanup.begin() as connection:
                await connection.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        finally:
            await cleanup.dispose()
