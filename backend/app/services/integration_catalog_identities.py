"""Reject ambiguous duplicate product identities across provider pages."""

from __future__ import annotations

from typing import Any

from app.models.integration import IntegrationSource
from app.services.integration_errors import IntegrationRequestError
from app.services.integration_field_map import field_map, mapped_value
from app.services.integration_values import as_text


def validate_catalog_identities(
    source: IntegrationSource,
    rows: list[dict[str, Any]],
    seen_external_ids: set[str],
    *,
    page: int,
) -> None:
    """Reject repeated catalog IDs before they can create false sync counts."""
    mapping = field_map(source)
    page_ids: set[str] = set()
    duplicate_ids: list[str] = []
    for row in rows:
        value = mapped_value(row, mapping, "product.external_id", "id", "external_id", "uuid", "product_id")
        identity = as_text(value, "id", "code", "value")
        if not identity:
            continue
        if identity in seen_external_ids or identity in page_ids:
            if identity not in duplicate_ids:
                duplicate_ids.append(identity)
            continue
        page_ids.add(identity)

    if duplicate_ids:
        examples = ", ".join(duplicate_ids[:5])
        raise IntegrationRequestError(
            f"El proveedor devolvió productos con identificadores repetidos en la página {page} "
            f"(ejemplos: {examples}). Revisa la paginación y el mapeo de 'ID externo': "
            "la sincronización se detuvo sin guardar contadores falsos."
        )
    seen_external_ids.update(page_ids)
