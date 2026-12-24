"""Map internal sales states to customer facing storefront order states."""

from __future__ import annotations

from typing import Any


def map_sale_status_to_order_status(status: Any) -> str:
    value = status.value if hasattr(status, "value") else str(status)
    normalized = value.strip().lower()
    return {
        "quote": "quote",
        "draft": "draft",
        "confirmed": "confirmed",
        "picking": "picking",
        "packing": "packing",
        "dispatched": "shipped",
        "cancelled": "cancelled",
        "delivered": "delivered",
        "completed": "completed",
    }.get(normalized, normalized)
