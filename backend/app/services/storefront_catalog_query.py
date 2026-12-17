"""Pure normalization helpers for public storefront catalog queries."""

import re
import unicodedata
import uuid


def normalize_catalog_sort(value: str | None) -> str:
    normalized = (value or "latest").strip().lower()
    allowed = {"latest", "best-selling", "price-low", "price-high", "oldest"}
    return normalized if normalized in allowed else "latest"


def normalize_catalog_text(value: str | None) -> str:
    return "".join(
        char for char in unicodedata.normalize("NFD", value or "")
        if unicodedata.category(char) != "Mn"
    ).lower()


def slugify_catalog_text(value: str | None) -> str:
    """Build a stable, URL-friendly value for public catalog facets."""
    return re.sub(r"[^a-z0-9]+", "-", normalize_catalog_text(value).strip()).strip("-")


def normalize_product_type_label(value: str | None) -> str:
    if not value:
        return "Otro"
    return " ".join(part.capitalize() for part in str(value).lower().split("_"))


def parse_multi_query_param(value: str | None) -> list[str]:
    return [item.strip() for item in (value or "").split(",") if item.strip()]


def parse_uuid_query_list(value: str | None, limit: int = 24) -> list[uuid.UUID]:
    parsed: list[uuid.UUID] = []
    for item in parse_multi_query_param(value):
        try:
            candidate = uuid.UUID(item)
        except (ValueError, AttributeError):
            continue
        if candidate not in parsed:
            parsed.append(candidate)
        if len(parsed) >= limit:
            break
    return parsed
