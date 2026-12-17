"""Normalize provider catalog rows into the catalog sync shape."""

from __future__ import annotations

from typing import Any

from app.models.integration import IntegrationSource
from app.services.integration_paths import _value
from app.services.integration_values import as_text


def catalog_transform_config(source: IntegrationSource) -> dict[str, Any]:
    transform = (source.configuration or {}).get("catalog_transform") or {}
    return transform if isinstance(transform, dict) else {}


def normalize_catalog_rows(source: IntegrationSource, rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Group flat provider variant rows by parent while preserving input order."""
    config = catalog_transform_config(source)
    if str(config.get("mode") or "").strip().lower() != "flat_variants":
        return rows

    parent_path = str(config.get("parent_path") or "item").strip()
    variant_id_path = str(config.get("variant_external_id_path") or "id").strip()
    variant_sku_path = str(config.get("variant_sku_path") or "sku").strip()
    name_paths = [str(path).strip() for path in (config.get("variant_name_paths") or []) if str(path).strip()]
    attribute_paths = [str(path).strip() for path in (config.get("variant_attribute_paths") or []) if str(path).strip()]
    grouped: dict[str, dict[str, Any]] = {}
    order: list[str] = []
    passthrough: list[dict[str, Any]] = []
    for index, raw_row in enumerate(rows):
        row = dict(raw_row)
        parent_key = as_text(_value(row, parent_path), "id", "code", "value")
        if not parent_key:
            passthrough.append(row)
            continue
        if parent_key not in grouped:
            parent = dict(row)
            parent["id"] = parent_key
            parent["external_id"] = parent_key
            parent["sku"] = parent_key
            parent["variants"] = []
            grouped[parent_key] = parent
            order.append(parent_key)

        variant = dict(row)
        variant_id = as_text(_value(row, variant_id_path), "id", "code", "value")
        variant_sku = as_text(_value(row, variant_sku_path), "id", "code", "value")
        variant["id"] = variant_id or variant_sku or f"{parent_key}:{index}"
        variant["sku"] = variant_sku or variant["id"]
        name_parts = [as_text(_value(row, path), "name", "title", "label", "value") for path in name_paths]
        variant["name"] = " / ".join(part for part in name_parts if part) or variant["sku"]
        attributes = {
            path.rsplit(".", 1)[-1]: _value(row, path)
            for path in attribute_paths
            if _value(row, path) not in (None, "")
        }
        if attributes:
            variant["attributes"] = attributes
        grouped[parent_key]["variants"].append(variant)
    return passthrough + [grouped[key] for key in order]
