"""Read configured provider field mappings with canonical fallbacks."""

from __future__ import annotations

from typing import Any

from app.models.integration import IntegrationSource
from app.services.catalog_attributes import _mapping_path
from app.services.integration_paths import _value


def field_map(source: IntegrationSource) -> dict[str, Any]:
    return (source.configuration or {}).get("field_map") or {}


def mapped_value(item: dict[str, Any], mapping: dict[str, Any], key: str, *fallbacks: str) -> Any:
    path = mapping.get(key)
    if isinstance(path, dict):
        # A disabled canonical field is an intentional exclusion. Do not
        # silently re-enable it through legacy fallback paths.
        if path.get("enabled") is False or path.get("excluded") is True:
            return None
        path = path.get("path")
    value = _value(item, path) if isinstance(path, str) and path else None
    if value not in (None, ""):
        return value
    for fallback in fallbacks:
        value = _value(item, fallback)
        if value not in (None, ""):
            return value
    return None


def mapped_context(
    item: dict[str, Any], mapping: dict[str, Any], key: str, collection_prefix: str, *fallbacks: str
) -> Any:
    path = _mapping_path(mapping, key)
    if path:
        prefix = collection_prefix.rstrip(".")
        if path.startswith(f"{prefix}."):
            path = path[len(prefix) + 1 :]
        elif path.startswith(f"{prefix}[]"):
            path = path[len(prefix) + 2 :].lstrip(".")
        value = _value(item, path)
        if value not in (None, ""):
            return value
    for fallback in fallbacks:
        value = _value(item, fallback)
        if value not in (None, ""):
            return value
    return None
