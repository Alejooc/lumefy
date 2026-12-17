"""Apply mapped barcode and selected attributes to an imported variant."""

from __future__ import annotations

from typing import Any, Callable


def apply_variant_fields(
    variant: Any,
    item: dict[str, Any],
    mapping: dict[str, Any],
    variants_prefix: str,
    *,
    attribute_selection: dict[str, Any],
    detected_attribute_keys: dict[str, Any],
    pending_attribute_cleanup: dict[str, Any],
    imported_attributes: dict[str, Any],
    mapped_context: Callable[..., Any],
    collect_variant_attributes: Callable[..., dict[str, Any]],
    merge_imported_attributes: Callable[..., tuple[dict[str, Any], dict[str, Any]]],
) -> dict[str, Any]:
    barcode = mapped_context(
        item, mapping, "variant.barcode", variants_prefix, "barcode", "ean", "upc", "gtin", "item_code"
    )
    if barcode not in (None, ""):
        variant.barcode = str(barcode)

    attributes = collect_variant_attributes(item, mapping, variants_prefix, attribute_selection)
    temporary_stock = mapped_context(
        item,
        mapping,
        "variant.stock_temp",
        variants_prefix,
        "stock_temp", "temporary_stock", "reserved",
    )
    if temporary_stock not in (None, ""):
        attributes["stock_temp"] = temporary_stock

    previous_attributes = (variant.attributes if isinstance(variant.attributes, dict) else {}).copy()
    stale_keys = set(pending_attribute_cleanup.get("variant", []))
    detected_keys = detected_attribute_keys.get("variant.attributes", [])
    selected_keys = attribute_selection.get("variant.attributes", detected_keys)
    stale_keys.update(set(detected_keys) - set(selected_keys))
    variant.attributes, imported_attributes = merge_imported_attributes(
        previous_attributes,
        attributes,
        imported_attributes,
        {str(key) for key in stale_keys},
    )
    return imported_attributes
