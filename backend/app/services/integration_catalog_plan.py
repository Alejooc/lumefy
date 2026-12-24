"""Read-only catalog import plan for one complete provider fetch."""

from __future__ import annotations

import json
from collections import Counter
from typing import Any, Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.integration import IntegrationRecordLink, IntegrationSource


def catalog_duplicate_keys(rows: list[dict[str, Any]], mapping: dict[str, Any], mapped: Callable[..., Any]) -> tuple[set[str], set[str]]:
    """Identify ambiguous provider identities before any catalog writes."""
    ids, skus = Counter(), Counter()
    for row in rows:
        external_id = mapped(row, mapping, "product.external_id", "id", "external_id", "uuid", "product_id")
        sku = mapped(row, mapping, "product.sku", "sku", "code", "reference")
        if external_id not in (None, ""):
            ids[str(external_id).strip()] += 1
        if sku not in (None, ""):
            skus[str(sku).strip()] += 1
    return {key for key, count in ids.items() if count > 1}, {key for key, count in skus.items() if count > 1}


def _canonical_json(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), default=str)


def _lookup_path(payload: Any, path: str) -> tuple[bool, Any]:
    current = payload
    for part in path.removeprefix("$.").split("."):
        key = part.removesuffix("[]")
        if isinstance(current, dict) and key in current:
            current = current[key]
        elif isinstance(current, list) and key.isdigit() and int(key) < len(current):
            current = current[int(key)]
        else:
            return False, None
    return True, current


def _mapping_state(row: dict[str, Any], mapping: dict[str, Any], canonical: str) -> str:
    if canonical not in mapping:
        return "omitted"
    entry = mapping[canonical]
    if isinstance(entry, dict):
        if entry.get("enabled") is False or entry.get("excluded") is True:
            return "excluded"
        path = entry.get("path")
    else:
        path = entry
    if not isinstance(path, str) or not path:
        return "omitted"
    present, value = _lookup_path(row, path)
    if not present:
        return "absent"
    if value is None:
        return "null"
    if value == "":
        return "empty"
    return "value"


def _is_explicit_removal(row: dict[str, Any]) -> bool:
    for key in ("deleted", "is_deleted", "removed"):
        if key not in row:
            continue
        value = row[key]
        if value is True or (isinstance(value, str) and value.strip().lower() in {"true", "yes", "1"}):
            return True
    return False


async def build_catalog_plan(
    db: AsyncSession,
    source: IntegrationSource,
    rows: list[dict[str, Any]],
    mapping: dict[str, Any],
    *,
    mapped: Callable[..., Any],
    complete_snapshot: bool,
) -> dict[str, Any]:
    """Classify fetched records without changing catalog, links, or inventory."""
    existing_result = await db.execute(
        select(IntegrationRecordLink).where(
            IntegrationRecordLink.source_id == source.id,
            IntegrationRecordLink.entity_type == "product",
        )
    )
    existing_links = list(existing_result.scalars().all())
    by_external_id = {str(link.external_id): link for link in existing_links}

    incoming_skus = {
        str(mapped(row, mapping, "product.sku", "sku", "code", "reference")).strip()
        for row in rows
        if mapped(row, mapping, "product.sku", "sku", "code", "reference") not in (None, "")
    }
    cross_source_links: list[IntegrationRecordLink] = []
    if source.company_id is not None and incoming_skus:
        cross_result = await db.execute(
            select(IntegrationRecordLink).join(
                IntegrationSource, IntegrationSource.id == IntegrationRecordLink.source_id
            ).where(
                IntegrationSource.company_id == source.company_id,
                IntegrationRecordLink.source_id != source.id,
                IntegrationRecordLink.entity_type == "product",
                IntegrationRecordLink.external_sku.in_(incoming_skus),
            )
        )
        cross_source_links = list(cross_result.scalars().all())

    cross_by_sku: dict[str, list[IntegrationRecordLink]] = {}
    for link in cross_source_links:
        if link.external_sku:
            cross_by_sku.setdefault(str(link.external_sku).strip(), []).append(link)

    duplicate_ids, duplicate_skus = catalog_duplicate_keys(rows, mapping, mapped)
    external_id_counts: dict[str, int] = {}
    for row in rows:
        raw_id = mapped(row, mapping, "product.external_id", "id", "external_id", "uuid", "product_id")
        if raw_id not in (None, ""):
            normalized_id = str(raw_id).strip()
            external_id_counts[normalized_id] = external_id_counts.get(normalized_id, 0) + 1
    counts = {"create": 0, "update": 0, "keep": 0, "conflict": 0, "invalid": 0, "explicit_removal": 0}
    expected_fields = (
        "product.external_id", "product.name", "product.sku", "product.description",
        "product.barcode", "product.price", "product.cost", "product.weight", "product.volume",
    )
    field_states = {
        key: {state: 0 for state in ("value", "absent", "null", "empty", "omitted", "excluded")}
        for key in expected_fields
    }
    conflicts: list[dict[str, Any]] = []
    for row in rows:
        for canonical in expected_fields:
            field_states[canonical][_mapping_state(row, mapping, canonical)] += 1
        if _is_explicit_removal(row):
            counts["explicit_removal"] += 1
            continue
        external_id_value = mapped(row, mapping, "product.external_id", "id", "external_id", "uuid", "product_id")
        name_value = mapped(row, mapping, "product.name", "name", "title", "product_name")
        if external_id_value in (None, "") or name_value in (None, ""):
            counts["invalid"] += 1
            continue
        external_id = str(external_id_value).strip()
        sku_value = mapped(row, mapping, "product.sku", "sku", "code", "reference")
        sku = str(sku_value).strip() if sku_value not in (None, "") else ""
        if external_id in duplicate_ids or sku in duplicate_skus:
            counts["conflict"] += 1
            reason = "ID externo duplicado en la respuesta." if external_id in duplicate_ids else "SKU duplicado en la respuesta."
            conflicts.append({"external_id": external_id, "sku": sku or None, "reason": reason, "homologation_allowed": False})
            continue
        current_link = by_external_id.get(external_id)
        other_links = cross_by_sku.get(sku, []) if sku else []
        current_product_id = current_link.local_product_id if current_link else None
        unrelated_links = [link for link in other_links if link.local_product_id != current_product_id]
        if unrelated_links:
            counts["conflict"] += 1
            conflicts.append({"external_id": external_id, "sku": sku or None, "reason": "SKU ya vinculado por otra conexión a otro producto.", "homologation_allowed": True})
        elif current_link is None:
            counts["create"] += 1
        elif _canonical_json(current_link.raw_payload or {}) == _canonical_json(row):
            counts["keep"] += 1
        else:
            counts["update"] += 1

    not_returned = sorted(set(by_external_id) - set(external_id_counts)) if complete_snapshot else []
    return {
        "counts": counts,
        "received_count": len(rows),
        "field_states": field_states,
        "not_returned_count": len(not_returned) if complete_snapshot else None,
        "not_returned_external_ids": not_returned[:100],
        "snapshot_complete": complete_snapshot,
        "detached_count": 0,
        "conflicts": conflicts[:100],
        "warnings": [] if complete_snapshot else [
            "El endpoint no está declarado como snapshot completo; no se calculan bajas ni productos no devueltos."
        ],
    }
