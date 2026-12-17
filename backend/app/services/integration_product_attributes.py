"""Select imported product attributes and determine obsolete imported keys."""

from __future__ import annotations

from typing import Any, Callable


def prepare_product_attributes(
    item: dict[str, Any],
    mapping: dict[str, Any],
    *,
    attribute_selection: dict[str, Any],
    detected_attribute_keys: dict[str, Any],
    pending_attribute_cleanup: dict[str, Any],
    collect_attributes: Callable[..., dict[str, Any]],
) -> tuple[dict[str, Any], set[str]]:
    attributes = collect_attributes(item, mapping, attribute_selection)
    stale_keys = set(pending_attribute_cleanup.get("product", []))
    for canonical, keys in detected_attribute_keys.items():
        if canonical.startswith("product.attributes."):
            stale_keys.update(set(keys) - set(attribute_selection.get(canonical, keys)))
    return attributes, stale_keys
