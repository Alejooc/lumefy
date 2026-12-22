from datetime import date, datetime
from app.api.v1.endpoints.reports import company_day_bounds, company_local_to_utc_naive


def test_report_date_bounds_follow_company_timezone_and_dst():
    start, end = company_day_bounds(date(2026, 3, 8), "America/New_York")

    assert start == datetime(2026, 3, 8, 5, 0)
    # The spring transition makes the local day 23 hours long.
    assert end == datetime(2026, 3, 9, 3, 59, 59, 999999)


def test_naive_filter_values_are_company_wall_time_and_aware_values_are_instants():
    local_midnight = company_local_to_utc_naive(datetime(2026, 12, 1, 0), "America/Bogota")
    utc_instant = company_local_to_utc_naive(datetime.fromisoformat("2026-12-01T00:00:00+00:00"), "America/Bogota")

    assert local_midnight == datetime(2026, 12, 1, 5)
    assert utc_instant == datetime(2026, 12, 1, 0)


def test_invalid_company_timezone_uses_existing_bogota_default():
    start, _ = company_day_bounds(date(2026, 12, 1), "Invalid/Company-Zone")

    assert start == datetime(2026, 12, 1, 5)
