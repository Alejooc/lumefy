import pytest

from app.api.v1.endpoints.pricelists import _parse_excel_number


@pytest.mark.parametrize(("value", "expected"), [
    ("1.234,56", 1234.56), ("1234.56", 1234.56), (0, 0),
    ("NaN", None), (float("inf"), None), ("-2", None), (True, None), ("texto", None),
])
def test_import_accepts_only_finite_nonnegative_prices(value, expected):
    assert _parse_excel_number(value) == expected
