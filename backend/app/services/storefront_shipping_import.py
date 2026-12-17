"""Parsing and normalization for storefront shipping destination imports."""
from __future__ import annotations

import io
import re
import unicodedata
from typing import Any

SHIPPING_IMPORT_MAX_BYTES = 10 * 1024 * 1024
SHIPPING_IMPORT_MAX_ROWS = 10_000

_COLUMN_ALIASES = {
    "country_code": ("country_code", "codigo_pais", "pais", "country"),
    "state_code": ("state_code", "department_code", "departamento_codigo", "codigo_departamento", "depto_codigo", "codigo_depto"),
    "state_name": ("state_name", "department", "departamento", "department_name", "nombre_departamento", "depto", "depto_nombre"),
    "city_code": ("city_code", "municipality_code", "municipio_codigo", "codigo_municipio", "codigo_ciudad", "city_id"),
    "city_name": ("city_name", "city", "municipality", "municipio", "ciudad", "nombre_ciudad", "nombre_municipio"),
    "destination_type": ("destination_type", "tipo_destino", "tipo"),
    "sort_order": ("sort_order", "orden", "prioridad"),
}


class ShippingImportError(ValueError):
    def __init__(self, status_code: int, message: str):
        super().__init__(message)
        self.status_code = status_code


def _fold_text(value: Any) -> str:
    text = unicodedata.normalize("NFKD", str(value or ""))
    return "".join(char for char in text if not unicodedata.combining(char))


def _normalize_import_column(value: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "_", _fold_text(value).lower()).strip("_")


def shipping_destination_name_key(value: str | None) -> str:
    return re.sub(r"\s+", " ", _fold_text(value)).strip().casefold()


def _cell_text(value: Any) -> str:
    import pandas as pd

    if value is None:
        return ""
    try:
        if pd.isna(value):
            return ""
    except (TypeError, ValueError):
        pass
    return str(value).strip()


def _cell_code(value: str) -> str:
    return value[:-2] if value.endswith(".0") and value[:-2].isdigit() else value


def read_shipping_import(filename: str, content: bytes) -> tuple[Any, dict[str, Any]]:
    import pandas as pd

    filename = filename.lower()
    if not filename.endswith((".csv", ".xls", ".xlsx")):
        raise ShippingImportError(400, "Formato invalido. Usa un archivo .xlsx, .xls o .csv.")
    if not content:
        raise ShippingImportError(400, "El archivo esta vacio.")
    if len(content) > SHIPPING_IMPORT_MAX_BYTES:
        raise ShippingImportError(413, "El archivo no puede superar 10 MB.")
    try:
        source = io.BytesIO(content)
        dataframe = pd.read_csv(source, dtype=object) if filename.endswith(".csv") else pd.read_excel(source, dtype=object)
    except Exception as exc:
        raise ShippingImportError(422, f"No se pudo leer el archivo: {exc}") from exc
    if dataframe.empty:
        raise ShippingImportError(422, "El archivo no contiene filas para importar.")
    if len(dataframe.index) > SHIPPING_IMPORT_MAX_ROWS:
        raise ShippingImportError(422, "El archivo no puede contener mas de 10.000 filas.")
    columns = {_normalize_import_column(column): column for column in dataframe.columns}
    selected = {}
    for field, aliases in _COLUMN_ALIASES.items():
        for alias in aliases:
            if alias in columns:
                selected[field] = columns[alias]
                break
    if "state_name" not in selected:
        raise ShippingImportError(422, "Falta una columna de departamento. Usa state_name o departamento.")
    return dataframe, selected


def parse_shipping_import_row(row: Any, columns: dict[str, Any]) -> dict[str, Any] | None:
    def cell(field: str) -> str:
        return _cell_text(row.get(columns[field])) if field in columns else ""

    state_name = cell("state_name")
    if not state_name:
        return None
    country_code = (_cell_code(cell("country_code")) or "CO").upper()
    state_code = _cell_code(cell("state_code"))
    city_code = _cell_code(cell("city_code"))
    city_name = cell("city_name")
    kind = cell("destination_type").casefold()
    if kind in {"departamento", "department", "depto"}:
        kind = "department"
    elif kind in {"ciudad", "city", "municipio", "municipality"}:
        kind = "city"
    else:
        kind = "city" if city_name or city_code else "department"
    if kind == "department":
        city_code = city_name = ""
    elif not city_name and not city_code:
        raise ValueError("una ciudad requiere city_name/ciudad o city_code/codigo_ciudad")
    sort_order = cell("sort_order")
    return {
        "country_code": country_code, "state_code": state_code, "state_name": state_name,
        "city_code": city_code, "city_name": city_name, "destination_type": kind,
        "sort_order": int(float(sort_order)) if sort_order else 0,
    }
