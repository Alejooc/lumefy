"""Catalog attribute mapping and ownership rules."""
from typing import Any

def _normal_key(value: Any) -> str:
    return "".join(char for char in str(value).lower() if char.isalnum())


def _mapping_path(mapping: dict[str, Any], key: str) -> str | None:
    value = mapping.get(key)
    if isinstance(value, dict):
        value = value.get("path")
    return str(value) if isinstance(value, str) and value else None


def _merge_imported_attributes(existing: dict, incoming: dict, imported: dict, excluded: set[str]) -> tuple[dict, dict]:
    """Only remove values still matching the last value written by this source."""
    result = existing.copy()
    ownership = imported.copy()
    excluded_normal = {_normal_key(key) for key in excluded}
    for key, value in imported.items():
        if _normal_key(key) in excluded_normal:
            if key in result and result[key] == value:
                del result[key]
            ownership.pop(key, None)
    result.update(incoming)
    ownership.update(incoming)
    return result, ownership


def _retain_unseen_attribute_choices(previous_keys: dict, previous_selection: dict, previous_map: dict,
                                     keys: dict, selection: dict, mapping: dict) -> tuple[dict, dict]:
    """A sample may omit keys that were present in an earlier detection."""
    keys = {canonical: list(values) for canonical, values in keys.items()}
    selection = {canonical: list(values) for canonical, values in selection.items()}
    for canonical, old_keys in previous_keys.items():
        old_path = _mapping_path(previous_map, canonical)
        if not old_path or old_path != _mapping_path(mapping, canonical):
            continue
        current = keys.setdefault(canonical, [])
        seen = {_normal_key(key) for key in current}
        missing = [key for key in old_keys if _normal_key(key) not in seen]
        current.extend(missing)
        chosen = selection.setdefault(canonical, [])
        old_chosen = {_normal_key(key) for key in previous_selection.get(canonical, old_keys)}
        chosen.extend(key for key in missing if _normal_key(key) in old_chosen)
    return keys, selection


def _attribute_cleanup_keys(
    attribute_keys: dict[str, list[str]],
    attribute_selection: dict[str, list[str]],
    mapping: dict[str, Any],
) -> tuple[set[str], set[str]]:
    product_keys: set[str] = set()
    variant_keys: set[str] = set()
    for canonical, keys in attribute_keys.items():
        selected = set(attribute_selection.get(canonical, keys))
        stale = set(keys) if not _mapping_path(mapping, canonical) else set(keys) - selected
        if canonical.startswith("product.attributes."):
            product_keys.update(stale)
        elif canonical == "variant.attributes":
            variant_keys.update(stale)
    return product_keys, variant_keys
