import io

import pytest

from app.services.storefront_shipping_import import (
    SHIPPING_IMPORT_MAX_BYTES, ShippingImportError, parse_shipping_import_row,
    read_shipping_import, shipping_destination_name_key,
)


def test_csv_preserves_codes_and_prefers_canonical_columns():
    data = (
        "Departamento,state_name,codigo_departamento,codigo_ciudad,ciudad,tipo,orden\n"
        "Ignored,Antioquia,05,05001,Medellin,ciudad,2\n"
        "Ignored,Bogota,11,11001,Bogota,departamento,1\n"
    ).encode()
    frame, columns = read_shipping_import("destinations.CSV", data)
    first = parse_shipping_import_row(frame.iloc[0], columns)
    second = parse_shipping_import_row(frame.iloc[1], columns)
    assert first == {"country_code": "CO", "state_code": "05", "state_name": "Antioquia",
                     "city_code": "05001", "city_name": "Medellin", "destination_type": "city", "sort_order": 2}
    assert second["destination_type"] == "department"
    assert second["city_code"] == second["city_name"] == ""


def test_excel_numeric_codes_and_missing_values():
    import pandas as pd

    buffer = io.BytesIO()
    pd.DataFrame([{"Departamento": "Antioquia", "state_code": 5.0, "city_code": 5001.0}]).to_excel(buffer, index=False)
    frame, columns = read_shipping_import("destinations.xlsx", buffer.getvalue())
    row = parse_shipping_import_row(frame.iloc[0], columns)
    assert row["state_code"] == "5"
    assert row["city_code"] == "5001"
    assert row["destination_type"] == "city"
    assert parse_shipping_import_row({"Departamento": None}, {"state_name": "Departamento"}) is None


@pytest.mark.parametrize("filename,data,status", [
    ("file.txt", b"x", 400),
    ("file.csv", b"", 400),
    ("file.csv", b"x" * (SHIPPING_IMPORT_MAX_BYTES + 1), 413),
    ("file.csv", b"name\nvalue\n", 422),
    ("file.csv", b"state_name\n", 422),
    ("file.csv", b"state_name\n" + b"A\n" * 10001, 422),
], ids=["extension", "empty", "size", "columns", "no-rows", "rows"])
def test_invalid_files_are_rejected(filename, data, status):
    with pytest.raises(ShippingImportError) as error:
        read_shipping_import(filename, data)
    assert error.value.status_code == status


def test_invalid_city_and_normalized_identity():
    with pytest.raises(ValueError):
        parse_shipping_import_row({"state": "Antioquia", "type": "city"}, {"state_name": "state", "destination_type": "type"})
    assert shipping_destination_name_key("  San   Andr\u00e9s ") == "san andres"
