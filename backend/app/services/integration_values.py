"""Normalize scalar values returned by external integration providers."""

from __future__ import annotations

from typing import Any


def as_float(value: Any, default: float | None = None) -> float | None:
    if value in (None, ""):
        return default
    try:
        return float(str(value).replace(",", "."))
    except (TypeError, ValueError):
        return default


def as_bool(value: Any, default: bool | None = None) -> bool | None:
    """Parse common boolean representations returned by providers."""
    if value in (None, ""):
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return bool(value)
    normalized = str(value).strip().casefold()
    if normalized in {"1", "true", "yes", "y", "si", "sí", "on", "active", "activo"}:
        return True
    if normalized in {"0", "false", "no", "n", "off", "inactive", "inactivo"}:
        return False
    return default


def as_text(value: Any, *keys: str) -> str | None:
    """Extract a usable label from scalar or object shaped provider values."""
    if value in (None, ""):
        return None
    if isinstance(value, dict):
        for key in keys or ("name", "title", "label", "value", "code", "id"):
            nested = value.get(key)
            if nested not in (None, "") and not isinstance(nested, (dict, list)):
                text = str(nested).strip()
                if text:
                    return text
        return None
    text = str(value).strip()
    return text or None


def as_choice(value: Any, choices: set[str]) -> str | None:
    text = as_text(value)
    if not text:
        return None
    normalized = text.upper()
    return normalized if normalized in choices else None
