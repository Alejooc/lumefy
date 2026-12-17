"""Normalize provider response envelopes and cursors."""

from __future__ import annotations

from typing import Any

from app.services.integration_errors import IntegrationRequestError
from app.services.integration_paths import _value


def extract_entity_rows(payload: Any, endpoint: dict[str, Any], entity: str, status_code: int) -> list[dict[str, Any]]:
    data = _value(payload, endpoint.get("data_path"), payload)
    if isinstance(data, dict):
        data = data.get("items") or data.get("results") or data.get("data") or []
        if not data and entity in {"products", "inventory"} and any(
            key in payload for key in (
                "product_id", "product_name", "name", "title", "variants", "sku", "stock", "quantity", "available",
            )
        ):
            data = [payload]
    if not isinstance(data, list):
        raise IntegrationRequestError(f"El endpoint de {entity} no devolvió una lista de registros.", status_code)
    return [item for item in data if isinstance(item, dict)]


def cursor_value(payload: Any, path: str) -> Any:
    value = _value(payload, path)
    if isinstance(value, dict):
        for key in ("cursor", "token", "value", "next"):
            if value.get(key) not in (None, ""):
                return value[key]
    return value
