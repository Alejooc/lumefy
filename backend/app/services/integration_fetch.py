"""Fetch provider catalog and inventory pages for integration syncs."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from app.models.integration import IntegrationSource
from app.services.integration_errors import IntegrationRequestError

ProgressCallback = Callable[..., Awaitable[None]]

async def fetch_entity(
    source: IntegrationSource,
    entity: str,
    progress_callback: ProgressCallback | None = None,
    *,
    endpoint_config: Callable[[IntegrationSource, str], dict[str, Any]],
    url_for: Callable[[IntegrationSource, str | None], str],
    incremental_request_url: Callable[[IntegrationSource, str, dict[str, Any], str], tuple[str, Any]],
    build_headers: Callable[[IntegrationSource], dict[str, str]],
    pagination_config: Callable[[dict[str, Any]], dict[str, Any]],
    report_progress: Callable[..., Awaitable[None]],
    request_json: Callable[[str, dict[str, str]], Awaitable[tuple[int, Any]]],
    extract_entity_rows: Callable[[Any, dict[str, Any], str, int], list[dict[str, Any]]],
    normalize_catalog_rows: Callable[[IntegrationSource, list[dict[str, Any]]], list[dict[str, Any]]],
    validate_catalog_identities: Callable[[IntegrationSource, list[dict[str, Any]], set[str], int], None],
    fetch_cursor_entity: Callable[..., Awaitable[list[dict[str, Any]]]],
    page_fingerprint: Callable[[list[dict[str, Any]]], str],
    catalog_transform_config: Callable[[IntegrationSource], dict[str, Any]],
    value: Callable[[Any, str | None], Any],
    as_float: Callable[[Any], float | None],
    url_with_query: Callable[[str, dict[str, Any]], str],
) -> list[dict[str, Any]]:
    endpoint = endpoint_config(source, entity)
    path = endpoint.get("path")
    if not path:
        return []
    url = url_for(source, str(path))
    url, incremental_value = incremental_request_url(source, entity, endpoint, url)
    headers = build_headers(source)
    pagination = pagination_config(endpoint)
    entity_label = "catálogo" if entity == "products" else ("órdenes" if entity == "orders" else "inventario")
    if not pagination.get("enabled", False):
        await report_progress(
            progress_callback,
            stage="FETCHING",
            message=(
                f"Consultando {entity_label} desde {incremental_value}..."
                if incremental_value
                else f"Consultando {entity_label}..."
            ),
            percent=10,
            current=0,
            total=1,
            entity=entity,
            page=1,
            pages_total=1,
        )
        status_code, payload = await request_json(url, headers)
        rows = extract_entity_rows(payload, endpoint, entity, status_code)
        if entity == "products":
            rows = normalize_catalog_rows(source, rows)
            validate_catalog_identities(source, rows, set(), page=1)
        await report_progress(
            progress_callback,
            stage="FETCHING",
            message=f"Datos de {entity_label} recibidos.",
            percent=40,
            current=1,
            total=1,
            entity=entity,
            page=1,
            pages_total=1,
            items_received=len(rows),
        )
        return rows

    pagination_type = str(pagination.get("type", "page")).lower()
    if pagination_type == "cursor":
        rows = await fetch_cursor_entity(
            source,
            entity,
            endpoint,
            url,
            headers,
            pagination,
            progress_callback,
        )
        if entity == "products":
            validate_catalog_identities(source, rows, set(), page=1)
        return rows
    if pagination_type != "page":
        raise IntegrationRequestError("La paginación configurada debe usar el tipo 'page' o 'cursor'.")

    page_param = str(pagination.get("page_param") or "page")
    per_page_param = str(pagination.get("per_page_param") or "per_page")
    page = max(1, int(pagination.get("start_page") or 1))
    per_page = max(1, int(pagination.get("per_page") or 50))
    max_pages = max(1, int(pagination.get("max_pages") or 1000))
    all_items: list[dict[str, Any]] = []
    seen_page_fingerprints: set[str] = set()
    seen_catalog_external_ids: set[str] = set()

    for _ in range(max_pages):
        page_url = url_with_query(url, {page_param: page, per_page_param: per_page})
        status_code, payload = await request_json(page_url, headers)
        page_items = extract_entity_rows(payload, endpoint, entity, status_code)
        if page_items:
            fingerprint = page_fingerprint(page_items)
            if fingerprint in seen_page_fingerprints:
                raise IntegrationRequestError(
                    f"El proveedor devolvió repetida la página {page} de {entity_label}. "
                    f"Revisa el parámetro de página ('{page_param}') y el tamaño ('{per_page_param}'); "
                    "la sincronización se detuvo para no actualizar repetidamente los mismos registros."
                )
            seen_page_fingerprints.add(fingerprint)
        if entity == "products" and str(catalog_transform_config(source).get("mode") or "").lower() != "flat_variants":
            validate_catalog_identities(
                source,
                page_items,
                seen_catalog_external_ids,
                page=page,
            )
        all_items.extend(page_items)

        metadata = payload.get("meta") if isinstance(payload, dict) else None
        pages_total_value = (
            metadata.get("pages") or metadata.get("last_page")
            if isinstance(metadata, dict)
            else None
        )
        # ``count`` is commonly the number of rows in the *current* page
        # (for example ``{"meta": {"count": 200}}``).  Treating it as the
        # global total makes a 3,000-item catalog stop after the first page
        # when the configured page size is 200.  Only an explicit ``total``
        # is safe as a collection-wide count; providers that expose another
        # total can opt in through ``pagination.total_path`` below.
        total_items_value = (
            metadata.get("total")
            if isinstance(metadata, dict)
            else None
        )
        pages_total = int(as_float(pages_total_value) or 0) or None
        total_items = int(as_float(total_items_value) or 0) or None
        progress_total = pages_total or max_pages
        progress_percent = 10 + int(30 * min(page, progress_total) / progress_total)
        await report_progress(
            progress_callback,
            stage="FETCHING",
            message=f"Descargando {entity_label}: página {page}{f' de {pages_total}' if pages_total else ''}.",
            percent=progress_percent,
            current=page,
            total=pages_total,
            entity=entity,
            page=page,
            pages_total=pages_total,
            items_received=len(all_items),
            items_total=total_items,
        )

        if not page_items:
            break
        next_value = value(payload, pagination.get("next_path")) if pagination.get("next_path") else None
        if pagination.get("next_path") and not next_value:
            break
        if pages_total is not None and page >= pages_total:
            break
        if total_items is not None and len(all_items) >= total_items:
            break
        last_page = as_float(value(payload, pagination.get("last_page_path"))) if pagination.get("last_page_path") else None
        if last_page is not None and page >= last_page:
            break
        total = as_float(value(payload, pagination.get("total_path"))) if pagination.get("total_path") else None
        if total is not None and len(all_items) >= total:
            break
        if len(page_items) < per_page:
            break
        page += 1
    else:
        raise IntegrationRequestError(
            f"La sincronización de {entity} superó el máximo de {max_pages} páginas configurado."
        )

    if entity == "products":
        all_items = normalize_catalog_rows(source, all_items)
        validate_catalog_identities(source, all_items, set(), page=1)

    await report_progress(
        progress_callback,
        stage="FETCHING",
        message=f"Datos de {entity_label} recibidos: {len(all_items)} registros.",
        percent=40,
        current=pages_total or page,
        total=pages_total,
        entity=entity,
        page=page,
        pages_total=pages_total,
        items_received=len(all_items),
        items_total=total_items,
    )
    return all_items
