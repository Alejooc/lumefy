import asyncio
import uuid
from datetime import date
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.dashboard import get_dashboard_stats


def _result(*, scalar=None, rows=None, scalar_rows=None):
    value = Mock()
    value.scalar.return_value = scalar
    value.all.return_value = rows or []
    value.one.return_value = (1, 125.0)
    value.scalars.return_value.all.return_value = scalar_rows or []
    return value


def test_dashboard_month_chart_obeys_custom_date_window_and_tenant():
    asyncio.run(_dashboard_month_chart_obeys_custom_date_window_and_tenant())


async def _dashboard_month_chart_obeys_custom_date_window_and_tenant():
    queries = []
    db = SimpleNamespace(
        execute=AsyncMock(side_effect=lambda query: _execute(query, queries)),
        get=AsyncMock(return_value=SimpleNamespace(currency_symbol="$")),
    )
    company_id = uuid.uuid4()
    branch_id = uuid.uuid4()
    user = SimpleNamespace(
        company_id=company_id,
        role=SimpleNamespace(permissions={
            "manage_users": True, "view_products": True, "view_sales": True, "view_reports": True,
        }),
        is_superuser=False,
    )

    data = await get_dashboard_stats(
        db=db, current_user=user,
        date_from=date(2025, 10, 15), date_to=date(2026, 1, 5), branch_id=branch_id,
    )

    assert data["monthly_sales"]["categories"] == ["Oct 25", "Nov 25", "Dic 25", "Ene 26"]
    assert data["monthly_sales"]["series"][0]["data"] == [100.0, 0.0, 0.0, 200.0]
    cards = {card["title"]: card for card in data["cards"]}
    assert cards["Pedidos"]["percentage"] == "0%"
    assert cards["Ingresos"]["percentage"] == "-99%"
    assert cards["Ingresos"]["number"] == "vs. período anterior"
    sql = str(queries[-1])
    params = queries[-1].compile().params
    assert "sales.company_id" in sql
    assert "sales.branch_id" in sql
    assert "sales.status NOT IN" in str(queries[4])
    assert str(params["created_at_1"]) == "2025-10-15 05:00:00"
    assert str(params["created_at_2"]) == "2026-01-06 05:00:00"


def test_dashboard_custom_day_bounds_use_company_timezone_across_dst():
    asyncio.run(_dashboard_custom_day_bounds_use_company_timezone_across_dst())


async def _dashboard_custom_day_bounds_use_company_timezone_across_dst():
    queries = []
    db = SimpleNamespace(
        execute=AsyncMock(side_effect=lambda query: _execute(query, queries)),
        get=AsyncMock(return_value=SimpleNamespace(currency_symbol="$", timezone="America/New_York")),
    )
    user = SimpleNamespace(
        company_id=uuid.uuid4(),
        role=SimpleNamespace(permissions={"view_dashboard": True, "view_sales": True}),
        is_superuser=False,
    )
    await get_dashboard_stats(db=db, current_user=user, date_from=date(2026, 3, 8), date_to=date(2026, 3, 8))

    params = queries[0].compile().params
    assert str(params["created_at_1"]) == "2026-03-08 05:00:00"
    assert str(params["created_at_2"]) == "2026-03-09 04:00:00"


def _execute(query, queries):
    queries.append(query)
    sql = str(query).lower()
    if "extract(month" in sql:
        return _result(rows=[(2025, 10, 100), (2026, 1, 200)])
    if "count(sales.id)" in sql and "sum(sales.total)" in sql:
        return _result(scalar=1)
    if "sum(sales.total)" in sql:
        return _result(scalar=1)
    if "count(sales.id)" in sql:
        return _result(scalar=1)
    if "select sales.id" in sql:
        return _result(scalar_rows=[])
    if "sale_day" in sql:
        return _result(rows=[])
    return _result(rows=[])


def test_dashboard_rejects_inverted_date_range_before_querying():
    asyncio.run(_dashboard_rejects_inverted_date_range_before_querying())


def test_dashboard_only_returns_data_authorized_by_role():
    asyncio.run(_dashboard_only_returns_data_authorized_by_role())


async def _dashboard_only_returns_data_authorized_by_role():
    queries = []
    db = SimpleNamespace(
        execute=AsyncMock(side_effect=lambda query: _execute(query, queries)),
        get=AsyncMock(return_value=SimpleNamespace(currency_symbol="$")),
    )
    user = SimpleNamespace(
        company_id=uuid.uuid4(),
        role=SimpleNamespace(permissions={"view_dashboard": True, "view_sales": True}),
        is_superuser=False,
    )

    data = await get_dashboard_stats(db=db, current_user=user)

    assert [card["title"] for card in data["cards"]] == ["Pedidos", "Ingresos"]
    assert data["recent_orders"] == []
    assert data["transactions"] == []
    assert len(queries) == 5
    assert db.get.await_count == 1


def test_dashboard_role_without_data_capabilities_receives_no_tenant_metrics():
    asyncio.run(_dashboard_role_without_data_capabilities_receives_no_tenant_metrics())


def test_dashboard_alerts_are_scoped_and_require_inventory_or_receivables_permission():
    asyncio.run(_dashboard_alerts_are_scoped_and_require_inventory_or_receivables_permission())


async def _dashboard_alerts_are_scoped_and_require_inventory_or_receivables_permission():
    queries = []
    db = SimpleNamespace(
        execute=AsyncMock(side_effect=lambda query: _execute(query, queries)),
        scalar=AsyncMock(return_value=2),
        get=AsyncMock(return_value=SimpleNamespace(currency_symbol="$", timezone="America/Bogota")),
    )
    company_id = uuid.uuid4()
    branch_id = uuid.uuid4()
    user = SimpleNamespace(
        company_id=company_id,
        role=SimpleNamespace(permissions={"view_dashboard": True, "view_inventory": True, "manage_sales": True}),
        is_superuser=False,
    )
    data = await get_dashboard_stats(db=db, current_user=user, branch_id=branch_id)

    assert [alert["kind"] for alert in data["alerts"]] == ["stock", "receivables"]
    assert data["alerts"][0]["route"] == "/inventory/replenishment"
    assert data["alerts"][1]["detail"] == "1 factura(s) · $125.00 por cobrar."
    assert db.scalar.await_count == 1
    receivable_sql = str(queries[3])
    assert "invoices.company_id" in receivable_sql
    assert "invoices.branch_id" in receivable_sql


def test_report_role_receives_aggregates_without_recent_order_details():
    asyncio.run(_report_role_receives_aggregates_without_recent_order_details())


async def _report_role_receives_aggregates_without_recent_order_details():
    queries = []
    db = SimpleNamespace(
        execute=AsyncMock(side_effect=lambda query: _execute(query, queries)),
        get=AsyncMock(return_value=SimpleNamespace(currency_symbol="$")),
    )
    user = SimpleNamespace(
        company_id=uuid.uuid4(),
        role=SimpleNamespace(permissions={"view_dashboard": True, "view_reports": True}),
        is_superuser=False,
    )

    data = await get_dashboard_stats(db=db, current_user=user)

    assert [card["title"] for card in data["cards"]] == ["Pedidos", "Ingresos"]
    assert data["recent_orders"] == []
    assert data["transactions"] == []
    assert len(queries) == 4


async def _dashboard_role_without_data_capabilities_receives_no_tenant_metrics():
    db = SimpleNamespace(execute=AsyncMock(), get=AsyncMock())
    user = SimpleNamespace(
        company_id=uuid.uuid4(),
        role=SimpleNamespace(permissions={"view_dashboard": True}),
        is_superuser=False,
    )

    data = await get_dashboard_stats(db=db, current_user=user)

    assert data["cards"] == []
    assert data["recent_orders"] == []
    assert data["transactions"] == []
    assert data["monthly_sales"] == {"categories": [], "series": []}
    assert data["income_overview"] == {"categories": [], "series": []}
    db.execute.assert_not_awaited()
    db.get.assert_not_awaited()


async def _dashboard_rejects_inverted_date_range_before_querying():
    db = SimpleNamespace(execute=AsyncMock(), get=AsyncMock())

    with pytest.raises(HTTPException) as error:
        await get_dashboard_stats(
            db=db, current_user=SimpleNamespace(company_id=uuid.uuid4()),
            date_from=date(2026, 2, 1), date_to=date(2026, 1, 1), branch_id=None,
        )

    assert error.value.status_code == 422
    db.execute.assert_not_awaited()
