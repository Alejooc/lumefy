from __future__ import annotations

import asyncio
import copy
import hashlib
import logging
from pathlib import Path
import re
import socket
import time
import uuid
from datetime import datetime
from functools import partial
from types import SimpleNamespace
from typing import Any
from urllib import parse as urlparse
from urllib import request as urlrequest

from sqlalchemy import func, or_, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from app.services.integration_errors import IntegrationRequestError
from app.services.integration_http import (
    read_limited as _read_limited_service,
    request_asset_sync as _request_asset_sync_service,
    request_json_sync as _request_json_sync_service,
    retry_delay as _retry_delay_service,
)
from app.services.integration_auth_headers import build_auth_headers as _build_auth_headers_service
from app.services.integration_url_security import (
    origin as _origin_service,
    url_for as _url_for_service,
    validate_outbound_url as _validate_outbound_url_service,
    validate_url_syntax as _validate_url_syntax_service,
)
from app.services.integration_sync_queue import (
    IntegrationSyncConflict,
    configuration_fingerprint,
    enqueue_sync as _enqueue_sync,
)
from app.services.integration_catalog_plan import build_catalog_plan, catalog_duplicate_keys
from app.services.integration_connector_access import connector_access_allowed
from app.services.integration_endpoints import endpoint_config as _endpoint_config
from app.services.integration_payloads import (
    cursor_value as _cursor_value,
    extract_entity_rows as _extract_entity_rows,
)
from app.services.integration_preview import (
    preview_error as _preview_error_service,
    preview_mapped_item as _preview_mapped_item_service,
    preview_request_details as _preview_request_details_service,
    safe_preview_url as _safe_preview_url,
)
from app.services.integration_attributes import (
    attribute_pairs as _attribute_pairs,
    collect_product_attributes as _collect_product_attributes,
    collect_variant_attributes as _collect_variant_attributes,
    remove_attribute_keys as _remove_attribute_keys,
)
from app.services.integration_catalog_identities import validate_catalog_identities as _validate_catalog_identities
from app.services.integration_field_map import (
    field_map as _field_map,
    mapped_context as _mapped_context,
    mapped_value as _mapped,
)
from app.services.integration_mapping_suggestions import (
    _attribute_key_names, _suggest_mapping_from_sample,
)
from app.services.integration_values import (
    as_bool as _as_bool,
    as_choice as _as_choice,
    as_float as _as_float,
    as_text as _as_text,
)
from app.services.integration_catalog_transform import (
    catalog_transform_config as _catalog_transform_config,
    normalize_catalog_rows as _normalize_catalog_rows,
)
from app.services.integration_webhooks import _webhook_config, _webhook_secret, verify_webhook_event, MAX_WEBHOOK_BODY_BYTES
from app.services.integration_paths import _value
from app.services.integration_pagination import (
    _pagination_config, _page_fingerprint, _incremental_config, _cursor_config, _inventory_batch_config,
    _url_with_query, _incremental_request_url,
)
from app.services.integration_prices import upsert_external_price_snapshot as _upsert_external_price_snapshot
from app.services.integration_price_import import seed_product_prices as _seed_product_prices
from app.services.integration_price_import import seed_variant_prices as _seed_variant_prices
from app.services.integration_product_fields import apply_product_fields as _apply_product_fields
from app.services.integration_variant_fields import apply_variant_fields as _apply_variant_fields
from app.services.integration_product_references import apply_product_references as _apply_product_references
from app.services.integration_product_attributes import prepare_product_attributes as _prepare_product_attributes
from app.services.integration_variant_records import find_or_create_variant as _find_or_create_variant
from app.services.integration_product_records import find_or_create_product as _find_or_create_product
from app.services.integration_catalog_variants import sync_catalog_variants as _sync_catalog_variants
from app.services.integration_catalog_product_link import persist_catalog_product_link as _persist_catalog_product_link
from app.services.integration_catalog_product_values import sync_catalog_product_values as _sync_catalog_product_values
from app.services.integration_catalog_product import sync_catalog_product as _sync_catalog_product
from app.services.integration_inventory_row_sync import sync_inventory_row as _sync_inventory_row
from app.services.integration_inventory_embedded_sync import sync_embedded_inventory_rows as _sync_embedded_inventory_rows
from app.services.integration_inventory_sync import (
    InventorySyncServices,
    sync_inventory as _sync_inventory_service,
)
from app.services.integration_product_units import apply_product_units as _apply_product_units
from app.services.catalog_attributes import (
    _mapping_path, _merge_imported_attributes,
    _retain_unseen_attribute_choices, _attribute_cleanup_keys,
)
from app.core.config import settings
from app.core.database import SessionLocal
from app.models.branch import Branch
from app.models.brand import Brand
from app.models.category import Category
from app.models.integration import (
    IntegrationRecordLink,
    IntegrationSource,
    IntegrationSyncRun,
)
from app.services.integration_inventory_writer import InventorySnapshotWriter
from app.services.integration_inventory_rows import normalize_inventory_row as _normalize_inventory_row
from app.services.integration_inventory_targets import resolve_inventory_targets as _resolve_inventory_targets
from app.services.integration_sync_errors import record_sync_item_error as _record_sync_item_error
from app.services.integration_progress import (
    ProgressCallback,
    build_terminal_progress as _build_terminal_progress,
    report_batch_progress as _report_batch_progress,
    report_progress as _report_progress,
)
from app.services.integration_run_state import complete_sync_run, fail_missing_source_run, fail_sync_run
from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.product import Product
from app.models.product_image import ProductImage
from app.models.product_variant import ProductVariant
from app.models.warehouse import Warehouse
from app.models.supplier import Supplier
from app.models.unit_of_measure import UnitOfMeasure


LOGGER = logging.getLogger("lumefy.integration")


def validate_source(source: IntegrationSource) -> None:
    from app.services.integration_price_freshness import valid_price_max_age
    if not valid_price_max_age((getattr(source, "configuration", None) or {}).get("price_max_age_minutes")):
        raise IntegrationRequestError("La vigencia de precios debe ser un número entero entre 1 y 525600 minutos.")
    if source.source_type.upper() != "REST":
        raise IntegrationRequestError("El primer conector soportado es REST.")
    _validate_outbound_url(source.base_url)
    webhook = _webhook_config(source)
    if webhook.get("enabled"):
        _webhook_secret(source)


def _validate_url_syntax(url: str) -> urlparse.SplitResult:
    return _validate_url_syntax_service(url)


def _validate_outbound_url(url: str) -> None:
    return _validate_outbound_url_service(
        url,
        allow_private_networks=settings.INTEGRATION_ALLOW_PRIVATE_NETWORKS,
        getaddrinfo=socket.getaddrinfo,
    )


def _origin(parsed: urlparse.SplitResult) -> tuple[str, str, int]:
    return _origin_service(parsed)


def _url_for(source: IntegrationSource, path: str | None) -> str:
    return _url_for_service(
        source, path, validate_syntax=_validate_url_syntax, get_origin=_origin,
        urljoin=urlparse.urljoin,
    )


def _build_headers(source: IntegrationSource) -> dict[str, str]:
    return _build_auth_headers_service(source)


class _SafeRedirectHandler(urlrequest.HTTPRedirectHandler):
    def __init__(self, allowed_origin: tuple[str, str, int]):
        super().__init__()
        self.allowed_origin = allowed_origin

    def redirect_request(self, req: Any, fp: Any, code: int, msg: str, headers: Any, newurl: str) -> Any:
        _validate_outbound_url(newurl)
        if _origin(_validate_url_syntax(newurl)) != self.allowed_origin:
            raise IntegrationRequestError("La API intentó redirigir la petición a otro host.")
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def _retry_delay(attempt: int, retry_after: Any = None) -> float:
    """Return a bounded delay for one transient provider failure."""
    return _retry_delay_service(
        attempt,
        retry_after,
        base_seconds=settings.INTEGRATION_RETRY_BASE_SECONDS,
        max_seconds=settings.INTEGRATION_RETRY_MAX_SECONDS,
    )


def _read_limited(response: Any, *, limit: int, too_large_message: str) -> bytes:
    return _read_limited_service(response, limit=limit, too_large_message=too_large_message)


def _request_json_sync(
    url: str,
    headers: dict[str, str],
    *,
    method: str = "GET",
    json_body: Any = None,
) -> tuple[int, Any]:
    return _request_json_sync_service(
        url, headers, method=method, json_body=json_body,
        validate_outbound_url=_validate_outbound_url,
        validate_url_syntax=_validate_url_syntax,
        origin=_origin,
        request_factory=urlrequest.Request,
        opener_factory=urlrequest.build_opener,
        redirect_handler_factory=_SafeRedirectHandler,
        retry_delay_fn=_retry_delay,
        read_limited_fn=_read_limited,
        retry_attempts=settings.INTEGRATION_RETRY_ATTEMPTS,
        request_timeout=settings.INTEGRATION_REQUEST_TIMEOUT_SECONDS,
        max_response_bytes=settings.INTEGRATION_MAX_RESPONSE_BYTES,
        sleep=time.sleep,
    )


async def _request_json(
    url: str,
    headers: dict[str, str],
    *,
    method: str = "GET",
    json_body: Any = None,
) -> tuple[int, Any]:
    return await asyncio.to_thread(_request_json_sync, url, headers, method=method, json_body=json_body)


from app.services.integration_asset_sync import sync_product_images
from app.services.integration_cursor_fetch import fetch_cursor_entity
from app.services.integration_fetch import fetch_entity
from app.services.integration_inventory_location import resolve_inventory_location
from app.services.integration_preflight import preflight_source as run_integration_preflight
from app.services.integration_embedded_inventory import load_embedded_inventory
from app.services.integration_inventory_fetch import (
    fetch_inventory,
    inventory_sku_values,
)
from app.services.integration_reference_data import (
    sync_brand,
    sync_category,
    sync_supplier,
    sync_unit_of_measure,
)
from app.services.integration_product_links import (
    find_link as _find_link,
    find_link_by_sku as _find_link_by_sku,
    resolve_linked_product,
    resolve_linked_variant,
)
from app.services.integration_asset_repair import (
    repair_external_integration_images as repair_external_integration_images_service,
)
from app.services.integration_assets import (
    LOCAL_IMAGE_EXTENSIONS,
    LOCAL_INTEGRATION_ASSET_PREFIX,
    MAX_PROXY_ASSET_BYTES,
    _image_download_concurrency,
    _integration_asset_directory,
    _is_local_image_url,
    _is_local_integration_asset,
    _is_remote_image_url,
    _local_asset_file_candidates,
    _local_asset_key,
    _local_asset_url,
    _local_integration_asset_path,
    cache_provider_asset as _cache_provider_asset_service,
    prune_orphaned_local_assets,
    remove_unreferenced_local_assets,
    provider_asset_url as _provider_asset_url,
    asset_url_matches_source as _asset_url_matches_source_service,
)


async def _cache_provider_asset(source: IntegrationSource, provider_url: str) -> str | None:
    return await _cache_provider_asset_service(source, provider_url, request_asset=request_asset)


def _asset_url_matches_source(source: IntegrationSource, url: str) -> bool:
    return _asset_url_matches_source_service(
        source, url, validate_url_syntax=_validate_url_syntax, origin=_origin,
    )


def _request_asset_sync(url: str, headers: dict[str, str]) -> tuple[str, bytes]:
    """Fetch one provider image while retaining the integration auth headers."""
    return _request_asset_sync_service(
        url, headers,
        validate_outbound_url=_validate_outbound_url,
        validate_url_syntax=_validate_url_syntax,
        origin=_origin,
        request_factory=urlrequest.Request,
        opener_factory=urlrequest.build_opener,
        redirect_handler_factory=_SafeRedirectHandler,
        retry_delay_fn=_retry_delay,
        read_limited_fn=_read_limited,
        retry_attempts=settings.INTEGRATION_RETRY_ATTEMPTS,
        request_timeout=settings.INTEGRATION_REQUEST_TIMEOUT_SECONDS,
        max_asset_bytes=MAX_PROXY_ASSET_BYTES,
        sleep=time.sleep,
    )


async def request_asset(source: IntegrationSource, url: str) -> tuple[str, bytes]:
    return await asyncio.to_thread(_request_asset_sync, url, _build_headers(source))


async def suggest_mapping_source(source: IntegrationSource) -> dict[str, Any]:
    validate_source(source)
    endpoint, request_url, pagination_enabled, page, page_size = _preview_request_details(source, "products")
    if not request_url:
        raise IntegrationRequestError("Configura primero el endpoint de productos.")
    status_code, payload = await _request_json(request_url, _build_headers(source))
    rows = _normalize_catalog_rows(source, _extract_entity_rows(payload, endpoint, "products", status_code))
    if not rows:
        raise IntegrationRequestError("La API respondió sin registros para detectar el mapeo.", status_code)
    suggestion = _suggest_mapping_from_sample(rows[0], rows)
    return {
        "source_id": source.id,
        "success": True,
        "message": "Mapeo sugerido a partir de la primera muestra. Revísalo antes de confirmarlo.",
        "request_url": _safe_preview_url(request_url),
        "sample_count": len(rows),
        "catalog_mode": "auto",
        "attribute_selection": (source.configuration or {}).get("attribute_selection") or {},
        **suggestion,
    }




def _as_list(value: Any) -> list[Any]:
    if isinstance(value, list):
        return value
    return []


def _asset_url(source: IntegrationSource, value: Any) -> str | None:
    return _provider_asset_url(source, value)


async def _sync_category(db: AsyncSession, source: IntegrationSource, name: str | None) -> uuid.UUID | None:
    return await sync_category(db, source, name, as_text=_as_text)


async def _sync_brand(db: AsyncSession, source: IntegrationSource, external_id: Any = None, name: Any = None) -> Brand | None:
    return await sync_brand(db, source, external_id, name, as_text=_as_text)


async def _sync_unit_of_measure(db: AsyncSession, source: IntegrationSource, name: Any = None) -> UnitOfMeasure | None:
    return await sync_unit_of_measure(db, source, name, as_text=_as_text)


async def _sync_supplier(
    db: AsyncSession, source: IntegrationSource, external_id: Any = None, name: Any = None,
) -> Supplier | None:
    return await sync_supplier(db, source, external_id, name, as_text=_as_text)


async def _sync_product_images(
    db: AsyncSession, source: IntegrationSource, product: Product, item: dict[str, Any],
    mapping: dict[str, Any], *, primary_image_url: str | None = None,
) -> None:
    await sync_product_images(
        db, source, product, item, mapping, primary_image_url=primary_image_url,
        mapping_path=_mapping_path, as_list=_as_list, value=_value, asset_url=_asset_url,
        is_remote_image_url=_is_remote_image_url, is_local_image_url=_is_local_image_url,
        image_download_concurrency=_image_download_concurrency,
        cache_asset=_cache_provider_asset, logger=LOGGER,
    )


async def repair_external_integration_images(
    db: AsyncSession, *, source_id: uuid.UUID | None = None, dry_run: bool = False,
) -> dict[str, int]:
    return await repair_external_integration_images_service(
        db, source_id=source_id, dry_run=dry_run,
        asset_url_matches_source=_asset_url_matches_source,
        is_local_image_url=_is_local_image_url,
        is_remote_image_url=_is_remote_image_url,
        cache_asset=_cache_provider_asset,
    )


def _preview_request_details(
    source: IntegrationSource, entity: str
) -> tuple[dict[str, Any], str | None, bool, int | None, int | None]:
    return _preview_request_details_service(source, entity, url_for=_url_for)


def _preview_mapped_item(item: dict[str, Any], mapping: dict[str, Any], entity: str) -> dict[str, Any]:
    return _preview_mapped_item_service(item, mapping, entity)


def _preview_error(source: IntegrationSource, entity: str, exc: Exception) -> dict[str, Any]:
    return _preview_error_service(source, entity, exc, request_details=_preview_request_details)


async def _preview_entity(source: IntegrationSource, entity: str, sample_limit: int = 10) -> dict[str, Any]:
    endpoint, request_url, pagination_enabled, page, page_size = _preview_request_details(source, entity)
    if not request_url:
        return {
            "available": False,
            "pagination_enabled": pagination_enabled,
            "page": page,
            "page_size": page_size,
            "received_count": 0,
            "mapped": [],
            "raw": [],
            "error": f"No hay endpoint configurado para {entity}.",
        }

    status_code, payload = await _request_json(request_url, _build_headers(source))
    rows = _extract_entity_rows(payload, endpoint, entity, status_code)
    if entity == "products":
        rows = _normalize_catalog_rows(source, rows)
    mapping = _field_map(source)
    variants_count = sum(len(_as_list(item.get("variants"))) for item in rows)
    images_count = sum(len(_as_list(item.get("images"))) for item in rows)
    attributes_count = sum(
        len(_attribute_pairs(item.get("specs")))
        + len(_attribute_pairs(item.get("props")))
        + (1 if item.get("material") not in (None, "") else 0)
        for item in rows
    )
    return {
        "available": True,
        "request_url": _safe_preview_url(request_url),
        "status_code": status_code,
        "pagination_enabled": pagination_enabled,
        "pagination_type": str(_pagination_config(endpoint).get("type", "page")) if pagination_enabled else None,
        "page": page,
        "page_size": page_size,
        "received_count": len(rows),
        "mapped": [_preview_mapped_item(item, mapping, entity) for item in rows[:sample_limit]],
        "raw": rows[:sample_limit],
        "variants_count": variants_count,
        "images_count": images_count,
        "attributes_count": attributes_count,
    }


async def preview_source(source: IntegrationSource) -> dict[str, Any]:
    validate_source(source)
    errors: list[str] = []
    try:
        products = await _preview_entity(source, "products")
    except (IntegrationRequestError, TypeError, ValueError) as exc:
        products = _preview_error(source, "products", exc)
    if products.get("error"):
        errors.append(f"Productos: {products['error']}")

    inventory = None
    if _endpoint_config(source, "inventory").get("path"):
        try:
            inventory = await _preview_entity(source, "inventory")
        except (IntegrationRequestError, TypeError, ValueError) as exc:
            inventory = _preview_error(source, "inventory", exc)
        if inventory.get("error"):
            errors.append(f"Inventario: {inventory['error']}")

    return {
        "success": not errors and bool(products.get("available")),
        "source_id": source.id,
        "message": "Vista previa generada. Solo se consultó la primera página y no se modificaron datos.",
        "products": products,
        "inventory": inventory,
        "errors": errors,
    }


def _preflight_auth(source: IntegrationSource) -> tuple[bool, str]:
    """Validate only the local credential shape; no secret is returned."""
    auth_type = (source.auth_type or "none").strip().lower()
    credentials = source.credentials or {}
    if auth_type in {"none", ""}:
        return True, "Sin autenticación configurada."
    if auth_type == "bearer":
        return (
            bool(credentials.get("token") or credentials.get("access_token")),
            "Token Bearer configurado." if credentials.get("token") or credentials.get("access_token") else "Falta el token Bearer.",
        )
    if auth_type in {"api_key", "apikey"}:
        configured = bool(credentials.get("api_key") or credentials.get("token"))
        return configured, "API key configurada." if configured else "Falta la API key."
    if auth_type == "basic":
        configured = bool(credentials.get("username") and credentials.get("password"))
        return configured, "Credenciales Basic configuradas." if configured else "Faltan usuario o contraseña Basic."
    if auth_type == "custom_headers":
        headers = credentials.get("headers")
        configured = bool(isinstance(headers, dict) and headers)
        return configured, "Encabezados personalizados configurados." if configured else "Faltan los encabezados personalizados."
    return False, f"Tipo de autenticación no soportado: {auth_type}."


async def preflight_source(db: AsyncSession, source: IntegrationSource) -> dict[str, Any]:
    return await run_integration_preflight(
        db, source, validate_source=validate_source, preflight_auth=_preflight_auth,
        endpoint_config=_endpoint_config, pagination_config=_pagination_config,
        cursor_config=_cursor_config, incremental_config=_incremental_config,
        inventory_batch_config=_inventory_batch_config,
        webhook_config=_webhook_config, webhook_secret=_webhook_secret,
        preview_source=preview_source, resolve_inventory_location=_resolve_inventory_location,
    )


async def simulate_catalog_plan(db: AsyncSession, source: IntegrationSource) -> dict[str, Any]:
    """Fetch and classify a full catalog without writing business data."""
    validate_source(source)
    configuration = copy.deepcopy(source.configuration or {})
    endpoints = configuration.get("endpoints") or {}
    product_endpoint = endpoints.get("products") if isinstance(endpoints, dict) else None
    product_endpoint = product_endpoint or configuration.get("products_endpoint")
    if isinstance(product_endpoint, dict):
        # A preview must read the full configured catalog, not the incremental
        # delta that a normal run would request after its last watermark.
        product_endpoint.pop("incremental", None)
    if not _endpoint_config(
        SimpleNamespace(configuration=configuration, provider_key=source.provider_key), "products"
    ).get("path"):
        raise IntegrationRequestError("Configura el endpoint de productos antes de simular el catálogo.")
    preview_source = SimpleNamespace(
        id=source.id,
        company_id=source.company_id,
        provider_key=source.provider_key,
        source_type=source.source_type,
        base_url=source.base_url,
        auth_type=source.auth_type,
        credentials=source.credentials,
        configuration=configuration,
        last_catalog_synced_at=None,
    )
    rows = await _fetch_entity(preview_source, "products")
    plan = await build_catalog_plan(
        db,
        source,
        rows,
        _field_map(source),
        mapped=_mapped,
        complete_snapshot=(configuration.get("catalog_snapshot_complete") is True),
    )
    plan["configuration_fingerprint"] = configuration_fingerprint(source.configuration)
    return plan


async def _fetch_cursor_entity(
    source: IntegrationSource, entity: str, endpoint: dict[str, Any], url: str,
    headers: dict[str, str], pagination: dict[str, Any],
    progress_callback: ProgressCallback | None = None,
) -> list[dict[str, Any]]:
    return await fetch_cursor_entity(
        source, entity, endpoint, url, headers, pagination, progress_callback,
        cursor_config=_cursor_config, url_with_query=_url_with_query,
        validate_url_syntax=_validate_url_syntax, origin=_origin, request_json=_request_json,
        extract_entity_rows=_extract_entity_rows, as_float=_as_float,
        report_progress=_report_progress, cursor_value=_cursor_value,
        normalize_catalog_rows=_normalize_catalog_rows,
    )


async def _fetch_entity(
    source: IntegrationSource, entity: str,
    progress_callback: ProgressCallback | None = None,
) -> list[dict[str, Any]]:
    return await fetch_entity(
        source, entity, progress_callback,
        endpoint_config=_endpoint_config, url_for=_url_for,
        incremental_request_url=_incremental_request_url, build_headers=_build_headers,
        pagination_config=_pagination_config, report_progress=_report_progress,
        request_json=_request_json, extract_entity_rows=_extract_entity_rows,
        normalize_catalog_rows=_normalize_catalog_rows,
        validate_catalog_identities=_validate_catalog_identities,
        fetch_cursor_entity=_fetch_cursor_entity, page_fingerprint=_page_fingerprint,
        catalog_transform_config=_catalog_transform_config, value=_value, as_float=_as_float,
        url_with_query=_url_with_query,
    )


async def _inventory_sku_values(
    db: AsyncSession, source: IntegrationSource,
    external_products: dict[str, Product] | None = None,
    external_variants: dict[str, ProductVariant] | None = None,
) -> list[str]:
    return await inventory_sku_values(db, source, external_products, external_variants)


async def _fetch_inventory(
    db: AsyncSession, source: IntegrationSource,
    external_products: dict[str, Product] | None = None,
    external_variants: dict[str, ProductVariant] | None = None,
    progress_callback: ProgressCallback | None = None,
) -> list[dict[str, Any]]:
    return await fetch_inventory(
        db, source, external_products, external_variants, progress_callback,
        endpoint_config=_endpoint_config, inventory_batch_config=_inventory_batch_config,
        fetch_entity=_fetch_entity, inventory_sku_values=_inventory_sku_values,
        report_progress=_report_progress, url_for=_url_for, build_headers=_build_headers,
        url_with_query=_url_with_query, request_json=_request_json,
        extract_entity_rows=_extract_entity_rows,
    )


async def test_source(source: IntegrationSource) -> dict[str, Any]:
    validate_source(source)
    endpoint = _endpoint_config(source, "products")
    path = endpoint.get("path") or (source.configuration or {}).get("test_path") or "/"
    test_url = _url_for(source, str(path))
    pagination = _pagination_config(endpoint)
    if pagination.get("enabled", False):
        if str(pagination.get("type", "page")).lower() == "cursor":
            cursor_config = _cursor_config(pagination)
            test_url = _url_with_query(
                test_url,
                {cursor_config["per_page_param"]: cursor_config["per_page"]},
            )
        else:
            test_url = _url_with_query(
                test_url,
                {
                    str(pagination.get("page_param") or "page"): max(1, int(pagination.get("start_page") or 1)),
                    str(pagination.get("per_page_param") or "per_page"): max(1, int(pagination.get("per_page") or 50)),
                },
            )
    status_code, payload = await _request_json(test_url, _build_headers(source))
    sample_count = len(_extract_entity_rows(payload, endpoint, "products", status_code))
    return {
        "success": 200 <= status_code < 300,
        "status_code": status_code,
        "message": "Conexión exitosa con el origen de datos.",
        "sample_count": sample_count,
    }


async def _resolve_inventory_location(
    db: AsyncSession, source: IntegrationSource,
) -> tuple[Branch | None, Warehouse | None]:
    return await resolve_inventory_location(db, source)


async def _linked_product(
    db: AsyncSession, source: IntegrationSource, external_id: str | None, sku: str | None,
) -> Product | None:
    return await resolve_linked_product(
        db, source, external_id, sku, find_link=_find_link, find_link_by_sku=_find_link_by_sku,
    )


async def _linked_variant(
    db: AsyncSession, source: IntegrationSource, external_id: str | None, sku: str | None,
) -> ProductVariant | None:
    return await resolve_linked_variant(
        db, source, external_id, sku, find_link=_find_link, find_link_by_sku=_find_link_by_sku,
    )


async def _load_embedded_inventory(
    db: AsyncSession, source: IntegrationSource, run: IntegrationSyncRun,
    progress_callback: ProgressCallback | None = None,
) -> list[dict[str, Any]]:
    return await load_embedded_inventory(
        db, source, run, progress_callback,
        fetch_entity=_fetch_entity, field_map=_field_map, mapped=_mapped,
        mapped_context=_mapped_context, as_list=_as_list, value=_value, as_float=_as_float,
        linked_product=_linked_product, linked_variant=_linked_variant,
    )


async def _sync_products(
    db: AsyncSession,
    source: IntegrationSource,
    run: IntegrationSyncRun,
    progress_callback: ProgressCallback | None = None,
) -> tuple[dict[str, Product], dict[str, ProductVariant], list[dict[str, Any]]]:
    items = await _fetch_entity(source, "products", progress_callback)
    mapping = _field_map(source)
    configuration = source.configuration or {}
    collections = configuration.get("collections") or {}
    variants_path = collections.get("variants_path") or "variants[]"
    variants_prefix = str(variants_path)
    if not variants_prefix.endswith("[]"):
        variants_prefix = f"{variants_prefix}[]"
    external_products: dict[str, Product] = {}
    external_variants: dict[str, ProductVariant] = {}
    embedded_inventory: list[dict[str, Any]] = []
    run.products_processed = len(items)

    await _report_batch_progress(
        progress_callback, run, entity="products", label="catálogo", current=0,
        total=len(items), created_field="products_created", updated_field="products_updated",
    )

    async def report_processed(index: int) -> None:
        await _report_batch_progress(
            progress_callback, run, entity="products", label="catálogo", current=index,
            total=len(items), created_field="products_created", updated_field="products_updated",
        )

    # These collaborators are independent of each provider row. Build them once
    # per catalog run instead of allocating identical partials inside the loop.
    product_services = {
        "mapped": _mapped,
        "as_float": _as_float,
        "record_error": _record_sync_item_error,
        "find_or_create_product": _find_or_create_product,
        "sync_product_values": partial(
            _sync_catalog_product_values,
            mapped=_mapped,
            as_float=_as_float,
            as_bool=_as_bool,
            as_choice=_as_choice,
            apply_fields=_apply_product_fields,
            asset_url=_asset_url,
            upsert_price_snapshot=_upsert_external_price_snapshot,
            seed_prices=_seed_product_prices,
        ),
        "apply_product_units": partial(
            _apply_product_units, mapped=_mapped, sync_unit=_sync_unit_of_measure,
        ),
        "prepare_product_attributes": partial(
            _prepare_product_attributes, collect_attributes=_collect_product_attributes,
        ),
        "apply_product_references": partial(
            _apply_product_references,
            mapped=_mapped,
            as_text=_as_text,
            sync_brand=_sync_brand,
            sync_supplier=_sync_supplier,
            sync_category=_sync_category,
        ),
        "merge_imported_attributes": _merge_imported_attributes,
        "sync_product_images": _sync_product_images,
        "persist_product_link": _persist_catalog_product_link,
        "sync_variants": partial(
            _sync_catalog_variants,
            as_list=_as_list,
            value=_value,
            mapped_context=_mapped_context,
            as_float=_as_float,
            record_error=_record_sync_item_error,
            find_or_create=_find_or_create_variant,
            find_link=_find_link,
            upsert_price_snapshot=_upsert_external_price_snapshot,
            seed_prices=_seed_variant_prices,
            apply_fields=_apply_variant_fields,
            collect_variant_attributes=_collect_variant_attributes,
            merge_imported_attributes=_merge_imported_attributes,
        ),
        "find_link": _find_link,
    }

    duplicate_ids, duplicate_skus = catalog_duplicate_keys(items, mapping, _mapped)
    for index, item in enumerate(items, start=1):
        external_id = str(_mapped(item, mapping, "product.external_id", "id", "external_id", "uuid", "product_id") or "").strip()
        sku = str(_mapped(item, mapping, "product.sku", "sku", "code", "reference") or "").strip()
        if external_id in duplicate_ids or (sku and sku in duplicate_skus):
            run.items_failed += 1
            _record_sync_item_error(run, "catalog_duplicate_identity", external_id=external_id, sku=sku)
            await report_processed(index)
            continue
        product_variants, product_inventory = await _sync_catalog_product(
            db,
            source,
            run,
            item,
            mapping,
            external_products,
            variants_path=variants_path,
            variants_prefix=variants_prefix,
            **product_services,
        )
        external_variants.update(product_variants)
        embedded_inventory.extend(product_inventory)
        await report_processed(index)

    return external_products, external_variants, embedded_inventory


async def _sync_inventory(
    db: AsyncSession,
    source: IntegrationSource,
    run: IntegrationSyncRun,
    external_products: dict[str, Product] | None = None,
    external_variants: dict[str, ProductVariant] | None = None,
    embedded_inventory: list[dict[str, Any]] | None = None,
    progress_callback: ProgressCallback | None = None,
) -> None:
    services = InventorySyncServices(
        fetch_inventory=_fetch_inventory,
        endpoint_config=_endpoint_config,
        load_embedded_inventory=_load_embedded_inventory,
        report_progress=_report_progress,
        resolve_location=_resolve_inventory_location,
        field_map=_field_map,
        report_batch_progress=_report_batch_progress,
        snapshot_writer=InventorySnapshotWriter,
        record_error=_record_sync_item_error,
        sync_embedded_rows=_sync_embedded_inventory_rows,
        sync_inventory_row=_sync_inventory_row,
        normalize_row=partial(_normalize_inventory_row, mapped=_mapped, as_float=_as_float),
        resolve_targets=_resolve_inventory_targets,
        linked_product=_linked_product,
        linked_variant=_linked_variant,
    )
    await _sync_inventory_service(
        db,
        source,
        run,
        services=services,
        external_products=external_products,
        external_variants=external_variants,
        embedded_inventory=embedded_inventory,
        progress_callback=progress_callback,
    )

async def enqueue_sync(
    db: AsyncSession,
    source: IntegrationSource,
    triggered_by_user_id: Any,
    *,
    sync_type: str,
    trigger_type: str = "MANUAL",
    commit: bool = True,
) -> IntegrationSyncRun:
    return await _enqueue_sync(
        db, source, triggered_by_user_id,
        sync_type=sync_type, trigger_type=trigger_type, commit=commit,
    )


async def execute_sync_run(db: AsyncSession, run: IntegrationSyncRun) -> IntegrationSyncRun:
    run_id = run.id
    source_id = run.source_id
    source = await db.get(IntegrationSource, source_id)
    if not source:
        fail_missing_source_run(run, finished_at=datetime.utcnow())
        await db.commit()
        return run
    if getattr(run, "status", "QUEUED") == "CANCELLED" or not getattr(source, "is_active", True):
        run.status = "CANCELLED"
        run.finished_at = datetime.utcnow()
        run.error_message = run.error_message or "La conexión asociada está pausada; no se ejecutó la sincronización."
        run.details = {
            **(run.details or {}),
            "progress": {
                "stage": "CANCELLED",
                "message": "La conexión está pausada y la sincronización no se ejecutó.",
            },
        }
        await db.commit()
        return run

    async def persist_progress(progress: dict[str, Any]) -> None:
        run.details = {**(run.details or {}), "progress": progress}
        try:
            async with SessionLocal() as progress_db:
                await progress_db.execute(
                    update(IntegrationSyncRun)
                    .where(IntegrationSyncRun.id == run_id)
                    .values(details=run.details)
                )
                await progress_db.commit()
        except Exception:  # noqa: BLE001 - progress must never stop the sync
            return

    try:
        reviewed_fingerprint = (run.details or {}).get("configuration_fingerprint")
        if reviewed_fingerprint and reviewed_fingerprint != configuration_fingerprint(source.configuration):
            raise IntegrationRequestError(
                "La configuración cambió después de poner la sincronización en cola. Revisa y vuelve a iniciar la ejecución."
            )
        if not await connector_access_allowed(db, source):
            raise IntegrationRequestError("La app asociada a esta conexión no está activa.")
        validate_source(source)
        await _report_progress(
            persist_progress,
            stage="STARTING",
            message="Preparando la sincronización...",
            percent=2,
            current=0,
            entity=run.sync_type.lower(),
        )

        # Progress is persisted through a short-lived session so the UI can
        # observe a long-running sync. Detach the run before processing starts:
        # the catalog/inventory transaction flushes products and variants in
        # batches, and keeping the run entity attached would lock its row until
        # the whole sync commits. The progress session would then wait forever
        # on that row while this transaction waits for the progress callback.
        # The run is merged back into the main session once processing finishes.
        db.expunge(run)

        if run.sync_type in {"CATALOG", "FULL"}:
            products, variants, embedded_inventory = await _sync_products(
                db, source, run, persist_progress
            )
        else:
            products, variants, embedded_inventory = {}, {}, None
        if run.sync_type in {"INVENTORY", "FULL"}:
            await _sync_inventory(
                db, source, run, products, variants, embedded_inventory, persist_progress
            )
        if run.sync_type == "ORDERS":
            from app.services.integration_orders import sync_external_orders

            await sync_external_orders(db, source, run, persist_progress)
        complete_sync_run(run, source, finished_at=datetime.utcnow(), build_terminal_progress=_build_terminal_progress)
        await db.merge(run)
        await db.commit()
    except Exception as exc:  # noqa: BLE001 - run status must be persisted for operator visibility
        await db.rollback()
        failed_run = await db.get(IntegrationSyncRun, run_id)
        failed_source = await db.get(IntegrationSource, source_id)
        if failed_run and failed_source:
            fail_sync_run(failed_run, failed_source, exc, finished_at=datetime.utcnow(), build_terminal_progress=_build_terminal_progress)
            await db.commit()
            return failed_run
    return run


async def sync_source(
    db: AsyncSession,
    source: IntegrationSource,
    triggered_by_user_id: Any,
    sync_type: str = "FULL",
) -> IntegrationSyncRun:
    """Backward-compatible synchronous entry point used by tests and internal callers."""
    run = await enqueue_sync(
        db,
        source,
        triggered_by_user_id,
        sync_type=sync_type,
        trigger_type="MANUAL",
    )
    run.status = "RUNNING"
    run.started_at = datetime.utcnow()
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        queued_run = await db.get(IntegrationSyncRun, run.id)
        if queued_run and queued_run.status == "QUEUED":
            await db.delete(queued_run)
            await db.commit()
        raise IntegrationSyncConflict("Ya hay otra sincronización ejecutándose para este origen.") from exc
    return await execute_sync_run(db, run)
