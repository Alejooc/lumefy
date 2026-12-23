from datetime import datetime, timezone

import pytest

from app.schemas.company import CompanyUpdate
from app.schemas.sale import SaleItemCreate, SaleTimelineEvent, normalize_sale_instant


def test_legacy_naive_sale_timestamp_is_explicit_utc_and_keeps_instant():
    historical = datetime(2026, 12, 17, 23, 59, 58)
    normalized = normalize_sale_instant(historical)

    assert normalized == datetime(2026, 12, 17, 23, 59, 58, tzinfo=timezone.utc)
    assert normalized.isoformat() == "2026-12-17T23:59:58+00:00"
    assert normalize_sale_instant(normalized) is normalized


def test_sale_timeline_schema_serializes_legacy_timestamp_with_utc_offset():
    event = SaleTimelineEvent(
        id="00000000-0000-0000-0000-000000000001",
        event_type="CREATED",
        title="Venta creada",
        created_at=datetime(2026, 12, 18, 0, 0, 1),
    )

    assert event.model_dump(mode="json")["created_at"] == "2026-12-18T00:00:01Z"


def test_company_timezone_is_validated_as_iana_zone():
    assert CompanyUpdate(timezone="America/Bogota").timezone == "America/Bogota"
    assert CompanyUpdate(timezone="UTC").timezone == "UTC"
    with pytest.raises(ValueError, match="Zona horaria IANA"):
        CompanyUpdate(timezone="Bogota/Invalid")


@pytest.mark.parametrize("field_value", [("quantity", 0), ("quantity", -1), ("price", -0.01),
                                          ("discount", -0.01), ("discount", 11), ("price", float("inf")),
                                          ("quantity", float("nan"))])
def test_sale_line_rejects_invalid_amounts(field_value):
    field, value = field_value
    with pytest.raises(ValueError):
        payload = {"product_id": "00000000-0000-0000-0000-000000000001",
                   "quantity": 1, "price": 10, "discount": 0}
        payload[field] = value
        SaleItemCreate(**payload)
