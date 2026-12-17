"""Normalize and select provider-owned product and variant attributes."""

from __future__ import annotations

from typing import Any

from app.services.catalog_attributes import _mapping_path, _normal_key
from app.services.integration_paths import _value


def attribute_pairs(value: Any) -> dict[str, Any]:
    if isinstance(value, dict):
        return {str(key): item for key, item in value.items() if item not in (None, "")}
    if not isinstance(value, list):
        return {}
    attributes: dict[str, Any] = {}
    for item in value:
        if not isinstance(item, dict):
            continue
        key = item.get("spec") or item.get("property") or item.get("name") or item.get("key")
        item_value = item.get("value")
        if item_value in (None, ""):
            item_value = item.get("custom_value")
        if key not in (None, "") and item_value not in (None, ""):
            attributes[str(key).strip()] = item_value
    return attributes


def selected_attribute_pairs(attributes: dict[str, Any], selected_keys: list[str] | None) -> dict[str, Any]:
    if selected_keys is None:
        return attributes
    selected = {_normal_key(key) for key in selected_keys}
    return {key: value for key, value in attributes.items() if _normal_key(key) in selected}


def remove_attribute_keys(attributes: dict[str, Any], removed_keys: set[str]) -> dict[str, Any]:
    removed = {_normal_key(key) for key in removed_keys}
    return {key: value for key, value in attributes.items() if _normal_key(key) not in removed}


def collect_product_attributes(
    item: dict[str, Any], mapping: dict[str, Any], attribute_selection: dict[str, list[str]] | None = None
) -> dict[str, Any]:
    attributes: dict[str, Any] = {}
    for canonical, path_value in mapping.items():
        if not canonical.startswith("product.attributes."):
            continue
        path = path_value.get("path") if isinstance(path_value, dict) else path_value
        raw = _value(item, path) if isinstance(path, str) else None
        key = canonical.removeprefix("product.attributes.")
        if isinstance(raw, (list, dict)):
            pairs = attribute_pairs(raw)
            if canonical in (attribute_selection or {}):
                pairs = selected_attribute_pairs(pairs, (attribute_selection or {})[canonical])
                attributes.update(pairs)
            else:
                attributes.update(pairs or {key: raw})
        elif raw not in (None, ""):
            attributes[key] = raw
    return attributes


def collect_variant_attributes(
    variant: dict[str, Any],
    mapping: dict[str, Any],
    collection_prefix: str,
    attribute_selection: dict[str, list[str]] | None = None,
) -> dict[str, Any]:
    path = _mapping_path(mapping, "variant.attributes")
    if not path:
        return {}
    prefix = collection_prefix.rstrip(".")
    if path.startswith(f"{prefix}."):
        path = path[len(prefix) + 1 :]
    elif path.startswith(f"{prefix}[]"):
        path = path[len(prefix) + 2 :].lstrip(".")
    attributes = attribute_pairs(_value(variant, path))
    if "variant.attributes" in (attribute_selection or {}):
        attributes = selected_attribute_pairs(attributes, (attribute_selection or {})["variant.attributes"])
    return attributes
