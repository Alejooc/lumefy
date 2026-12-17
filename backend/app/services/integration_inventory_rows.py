"""Normalize mapped provider inventory rows before resolving local records."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable


@dataclass(frozen=True)
class InventoryRow:
    variant_external_id: str | None
    variant_sku: str | None
    external_id: str | None
    sku: str | None
    quantity: float | None


def normalize_inventory_row(
    item: dict[str, Any],
    mapping: dict[str, Any],
    *,
    mapped: Callable[..., Any],
    as_float: Callable[[Any], float | None],
) -> InventoryRow:
    def text_value(key: str, *fallbacks: str) -> str | None:
        value = mapped(item, mapping, key, *fallbacks)
        return str(value).strip() if value not in (None, "") else None

    return InventoryRow(
        variant_external_id=text_value(
            "inventory.variant_external_id", "variant_id", "product_variant_id", "variant_external_id"
        ),
        variant_sku=text_value(
            "inventory.variant_sku", "variant_sku", "sku", "product_sku", "thosku", "item_code", "code", "reference"
        ),
        external_id=text_value(
            "inventory.external_id", "product_id", "product_external_id", "external_id", "id"
        ),
        sku=text_value(
            "inventory.sku", "sku", "product_sku", "thosku", "item_code", "code", "reference"
        ),
        quantity=as_float(mapped(
            item,
            mapping,
            "inventory.quantity",
            "quantity", "stock", "available", "available_stock", "qty", "existence", "existencias",
        )),
    )
