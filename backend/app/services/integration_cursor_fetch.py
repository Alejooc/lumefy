"""Cursor pagination for external integration catalogs."""

from __future__ import annotations

from typing import Any, Awaitable, Callable

from app.models.integration import IntegrationSource
from app.services.integration_errors import IntegrationRequestError

ProgressCallback = Callable[..., Awaitable[None]]

async def fetch_cursor_entity(
    source: IntegrationSource,
    entity: str,
    endpoint: dict[str, Any],
    url: str,
    headers: dict[str, str],
    pagination: dict[str, Any],
    progress_callback: ProgressCallback | None = None,
    *,
    cursor_config: Callable[[dict[str, Any]], dict[str, Any]],
    url_with_query: Callable[[str, dict[str, Any]], str],
    validate_url_syntax: Callable[[str], Any],
    origin: Callable[[Any], Any],
    request_json: Callable[[str, dict[str, str]], Awaitable[tuple[int, Any]]],
    extract_entity_rows: Callable[[Any, dict[str, Any], str, int], list[dict[str, Any]]],
    as_float: Callable[[Any], float | None],
    report_progress: Callable[..., Awaitable[None]],
    cursor_value: Callable[[Any, str | None], Any],
    normalize_catalog_rows: Callable[[IntegrationSource, list[dict[str, Any]]], list[dict[str, Any]]],
) -> list[dict[str, Any]]:
    """Fetch a cursor-paginated endpoint with a hard request limit."""

    cursor = pagination.get("start_cursor")
    cursor_config = cursor_config(pagination)
    all_items: list[dict[str, Any]] = []
    seen_cursors: set[str] = set()
    page = 1
    pages_total: int | None = None
    total_items: int | None = None
    entity_label = "catálogo" if entity == "products" else ("órdenes" if entity == "orders" else "inventario")

    for _ in range(cursor_config["max_pages"]):
        if cursor in (None, ""):
            request_url = url_with_query(
                url,
                {cursor_config["per_page_param"]: cursor_config["per_page"]},
            )
        elif isinstance(cursor, str) and (cursor.startswith("http://") or cursor.startswith("https://")):
            next_url = validate_url_syntax(cursor)
            base_url = validate_url_syntax(url)
            if origin(next_url) != origin(base_url):
                raise IntegrationRequestError("El cursor del proveedor apunta a un host distinto al configurado.")
            request_url = cursor
        else:
            request_url = url_with_query(
                url,
                {
                    cursor_config["cursor_param"]: cursor,
                    cursor_config["per_page_param"]: cursor_config["per_page"],
                },
            )

        status_code, payload = await request_json(request_url, headers)
        page_items = extract_entity_rows(payload, endpoint, entity, status_code)
        all_items.extend(page_items)
        metadata = payload.get("meta") if isinstance(payload, dict) else None
        if isinstance(metadata, dict):
            pages_total = int(as_float(metadata.get("pages") or metadata.get("last_page")) or 0) or None
            total_items = int(as_float(metadata.get("total") or metadata.get("count")) or 0) or None
        progress_total = pages_total or cursor_config["max_pages"]
        await report_progress(
            progress_callback,
            stage="FETCHING",
            message=f"Descargando {entity_label}: lote {page}{f' de {pages_total}' if pages_total else ''}.",
            percent=10 + int(30 * min(page, progress_total) / progress_total),
            current=page,
            total=pages_total,
            entity=entity,
            page=page,
            pages_total=pages_total,
            items_received=len(all_items),
            items_total=total_items,
        )

        next_cursor = cursor_value(payload, cursor_config["next_cursor_path"])
        if not page_items or next_cursor in (None, ""):
            break
        cursor_key = str(next_cursor)
        if cursor_key in seen_cursors:
            raise IntegrationRequestError("El proveedor devolvió un cursor repetido; se detuvo la sincronización.")
        seen_cursors.add(cursor_key)
        cursor = next_cursor
        page += 1
    else:
        raise IntegrationRequestError(
            f"La sincronización de {entity} superó el máximo de {cursor_config['max_pages']} páginas configurado."
        )

    if entity == "products":
        all_items = normalize_catalog_rows(source, all_items)

    await report_progress(
        progress_callback,
        stage="FETCHING",
        message=f"Datos de {entity_label} recibidos: {len(all_items)} registros.",
        percent=40,
        current=page,
        total=pages_total,
        entity=entity,
        page=page,
        pages_total=pages_total,
        items_received=len(all_items),
        items_total=total_items,
    )
    return all_items
