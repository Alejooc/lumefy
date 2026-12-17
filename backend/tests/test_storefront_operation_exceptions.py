import asyncio
import os
import uuid
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

from app.api.v1.endpoints.storefront import get_storefront_operation_exceptions
from app.services.storefront_operation_exceptions import select_late_payment_approval_events


def _rows(rows):
    result = Mock()
    result.all.return_value = rows
    result.scalars.return_value.all.return_value = rows
    return result


def test_exceptions_are_summarized_and_queries_are_tenant_scoped():
    asyncio.run(_test_exceptions_are_summarized_and_queries_are_tenant_scoped())


def test_late_approval_exposes_reconciliation_evidence_without_mutating_order():
    asyncio.run(_test_late_approval_exposes_reconciliation_evidence_without_mutating_order())


def test_resolved_late_approval_is_removed_from_pending_exceptions():
    asyncio.run(_test_resolved_late_approval_is_removed_from_pending_exceptions())


def test_late_approval_selection_filters_status_missing_id_and_duplicate_sales():
    known_sale = str(uuid.uuid4())
    eligible = SimpleNamespace(entity_id=str(uuid.uuid4()), details={"metadata": {"received": "APPROVED_PARTIAL"}})
    rows = [
        eligible,
        SimpleNamespace(entity_id=known_sale, details={"metadata": {"received": "approved"}}),
        SimpleNamespace(entity_id=None, details={"metadata": {"received": "approved"}}),
        SimpleNamespace(entity_id=str(uuid.uuid4()), details={"metadata": {"received": "pending"}}),
    ]

    selected = select_late_payment_approval_events(rows, {known_sale})

    assert len(selected) == 1
    assert selected[0][0] is eligible
    assert selected[0][3] == "approved_partial"
    assert selected[0][4] == eligible.entity_id


def test_late_payment_resolution_lookup_is_company_scoped_in_postgres():
    url = os.getenv("LUMEFY_TEST_DATABASE_URL")
    if not url:
        import pytest
        pytest.skip("LUMEFY_TEST_DATABASE_URL is not configured")
    asyncio.run(_test_late_payment_resolution_lookup_is_company_scoped_in_postgres(url))


async def _test_late_payment_resolution_lookup_is_company_scoped_in_postgres(url):
    from sqlalchemy import text
    from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
    from sqlalchemy.schema import CreateTable

    from app.models.audit import AuditLog
    from app.models.integration import IntegrationSource, IntegrationSyncRun
    from app.models.sale import Sale
    from app.models.storefront import StorefrontOrder

    schema = f"storefront_exceptions_{uuid.uuid4().hex}"
    engine = create_async_engine(url, connect_args={"server_settings": {"search_path": schema}})
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    company_id, other_company_id = uuid.uuid4(), uuid.uuid4()
    event_id, cross_tenant_event_id = uuid.uuid4(), uuid.uuid4()
    resolved_sale_id, pending_sale_id = uuid.uuid4(), uuid.uuid4()
    now = datetime.now(timezone.utc)
    try:
        async with engine.begin() as conn:
            await conn.execute(text(f'CREATE SCHEMA "{schema}"'))
            await conn.run_sync(Sale.status.type.create)
            for model in (AuditLog, IntegrationSource, IntegrationSyncRun, Sale, StorefrontOrder):
                await conn.execute(CreateTable(model.__table__, include_foreign_key_constraints=[]))
        async with sessions.begin() as db:
            db.add_all([
                AuditLog(id=event_id, company_id=company_id, action="PAYMENT_STATUS_IGNORED",
                         entity_type="Sale", entity_id=str(resolved_sale_id),
                         details={"metadata": {"received": "approved", "current": "expired"}}, created_at=now),
                AuditLog(id=cross_tenant_event_id, company_id=company_id, action="PAYMENT_STATUS_IGNORED",
                         entity_type="Sale", entity_id=str(pending_sale_id),
                         details={"metadata": {"received": "approved_partial", "current": "cancelled"}}, created_at=now),
                AuditLog(company_id=company_id, action="LATE_PAYMENT_ALERT_RESOLVED",
                         entity_type="LatePaymentResolution", entity_id=str(event_id),
                         details={}, created_at=now),
                AuditLog(company_id=other_company_id, action="LATE_PAYMENT_ALERT_RESOLVED",
                         entity_type="LatePaymentResolution", entity_id=str(cross_tenant_event_id),
                         details={}, created_at=now),
            ])
        async with sessions() as db:
            result = await get_storefront_operation_exceptions(
                db=db, current_user=SimpleNamespace(company_id=company_id)
            )
        assert result["storefront_exception_count"] == 1
        assert result["storefront_exceptions"][0]["kind"] == "LATE_PAYMENT_APPROVAL"
        assert result["storefront_exceptions"][0]["audit_event_id"] == str(cross_tenant_event_id)
        assert result["storefront_exceptions"][0]["sale_id"] == str(pending_sale_id)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE'))
        await engine.dispose()


async def _test_resolved_late_approval_is_removed_from_pending_exceptions():
    event_id = uuid.uuid4()
    late_event = SimpleNamespace(
        id=event_id,
        entity_id=str(uuid.uuid4()),
        created_at=datetime.now(timezone.utc),
        details={"metadata": {"received": "approved"}},
    )

    results = [_rows([]), _rows([late_event]), _rows([str(event_id)]), _rows([])]
    db = SimpleNamespace(execute=AsyncMock(side_effect=results))
    result = await get_storefront_operation_exceptions(
        db=db, current_user=SimpleNamespace(company_id=uuid.uuid4())
    )

    assert result["storefront_exceptions"] == []
    assert result["storefront_exception_count"] == 0


async def _test_late_approval_exposes_reconciliation_evidence_without_mutating_order():
    now = datetime.now(timezone.utc)
    sale_id = uuid.uuid4()
    event_id = uuid.uuid4()
    late_event = SimpleNamespace(
        id=event_id,
        entity_id=str(sale_id),
        created_at=now,
        details={
            "provider": "wompi",
            "reference": "txn-123",
            "metadata": {"current": "expired", "received": "approved"},
        },
    )
    queries = []

    def execute(query):
        queries.append(query)
        if len(queries) == 1:
            return _rows([])
        if len(queries) == 2:
            return _rows([late_event])
        return _rows([])

    db = SimpleNamespace(execute=AsyncMock(side_effect=execute))
    result = await get_storefront_operation_exceptions(
        db=db, current_user=SimpleNamespace(company_id=uuid.uuid4())
    )

    assert len(result["storefront_exceptions"]) == 1
    exception = result["storefront_exceptions"][0]
    assert exception["kind"] == "LATE_PAYMENT_APPROVAL"
    assert exception["provider"] == "wompi"
    assert exception["transaction_reference"] == "txn-123"
    assert exception["received_status"] == "approved"
    assert exception["audit_event_id"] == str(event_id)
    assert exception["manual_resolution_required"] is True
    assert exception["amount"] is None
    assert "no reabre ni reembolsa automáticamente" in exception["detail"]
    assert len(queries) == 4
    assert "audit_logs.company_id" in str(queries[1])
    assert "audit_logs.company_id" in str(queries[2])
    assert "audit_logs.entity_id IN" in str(queries[2])


async def _test_exceptions_are_summarized_and_queries_are_tenant_scoped():
    now = datetime.now(timezone.utc)
    sale_id = uuid.uuid4()
    order = SimpleNamespace(
        sale_id=sale_id, payment_status="approved_stock_unavailable", created_at=now,
    )
    run = SimpleNamespace(
        sync_type="CATALOG", error_message="Provider timeout", created_at=now,
    )
    source_name = "Online catalog"
    queries = []

    def execute(query):
        queries.append(query)
        if len(queries) == 1:
            return _rows([(order, "CANCELLED", 125.0)])
        if len(queries) in {2, 3}:
            return _rows([])
        return _rows([(run, source_name)])

    db = SimpleNamespace(execute=AsyncMock(side_effect=execute))
    result = await get_storefront_operation_exceptions(
        db=db, current_user=SimpleNamespace(company_id=uuid.uuid4())
    )

    assert result["storefront_exception_count"] == 1
    assert result["integration_failure_count"] == 1
    assert result["storefront_exceptions"][0]["kind"] == "PAYMENT_STOCK_REVIEW"
    assert result["storefront_exceptions"][0]["amount"] == 125
    assert result["integration_failures"][0]["source_name"] == source_name
    assert result["integration_failures"][0]["kind"] == "INTEGRATION_SYNC_FAILED"
    assert result["integration_failures"][0]["title"] == "Sincronización catalog fallida"
    assert result["integration_failures"][0]["detail"] == "Provider timeout"
    assert result["integration_failures"][0]["route"] == "/integrations"
    assert "storefront_orders.company_id" in str(queries[0])
    assert "integration_sources.company_id" in str(queries[3])
    integration_query = str(queries[3]).lower()
    assert "not (exists" in integration_query
    assert "recovered_integration_sync_run.status =" in integration_query
    assert "recovered_integration_sync_run.sync_type = integration_sync_runs.sync_type" in integration_query
