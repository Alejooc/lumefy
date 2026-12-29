from functools import partial
import asyncio
import secrets
import json
import logging
import mimetypes
from pathlib import Path
from html import escape
import re
import uuid
from urllib.parse import quote, urlencode, urlsplit
from datetime import datetime, timedelta, timezone
from decimal import Decimal, InvalidOperation
from typing import Annotated, Any, List
import requests
import dns.resolver

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import and_, delete, exists, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import load_only, selectinload

from app.services.storefront_webhook_signatures import (
    _safe_string, _format_payu_confirmation_amount, _has_valid_payu_confirmation_signature,
    _has_valid_mercadopago_webhook_signature, _has_valid_basic_auth,
    _read_wompi_event_property, _has_valid_wompi_event_signature,
)
from app.services.storefront_variant_facets import (
    _split_variant_tokens, _normalized_variant_attributes, _is_measure_label,
    _extract_variant_facets, _available_variant_facets, _variant_attribute,
)
from app.core import auth, security
from app.core.audit import log_activity, log_sale_event
from app.core.database import get_db
from app.core.permissions import PermissionChecker
from app.core.storefront_access import StorefrontPermissionChecker, public_ecommerce_enabled
from app.core.plan_limits import PlanLimitChecker
from app.core.config import settings
from app.core.rate_limit import limiter
from app.models.branch import Branch
from app.models.warehouse import Warehouse
from app.models.company import Company
from app.models.brand import Brand
from app.models.category import Category
from app.models.inventory import Inventory
from app.models.inventory_movement import InventoryMovement, MovementType
from app.models.sale import Payment, Sale, SaleItem, SaleStatus
from app.models.logistics import SalePackage
from app.models.product import Product
from app.models.product_image import ProductImage
from app.models.product_variant import ProductVariant
from app.models.user import User
from app.models.audit import AuditLog
from app.models.integration import IntegrationSource, IntegrationSyncRun
from app.models.client import Client
from app.models.pricelist import PriceList
from app.models.app_definition import AppDefinition
from app.models.company_app_install import CompanyAppInstall
from app.models.storefront_customer import StorefrontCustomerAccount
from app.models.storefront_newsletter import StorefrontNewsletterSubscription
from app.services.email import EmailService
from app.services.outbox import enqueue_outbox_event
from app.services.storefront_payment_expiry import (
    REJECTED_PAYMENT_STATUSES,
    describe_ignored_payment_status_update,
    payment_pending_deadline,
    should_ignore_payment_status_update,
)
from app.services.storefront_readiness import summarize_payment_readiness
from app.services.storefront_checkout_inventory import validate_checkout_inventory as _validate_checkout_inventory
from app.services.storefront_checkout_products import (
    load_checkout_products as _load_checkout_products, published_unit_price as _published_unit_price,
)
from app.services.storefront_catalog_filters import CatalogFilters, matches_catalog_filters, catalog_sort_key
from app.services.storefront_catalog_facets import compute_catalog_facet_counts
from app.services.storefront_catalog_facet_response import build_catalog_facet_response
from app.services.storefront_catalog_context import (
    apply_catalog_stock_context, build_catalog_product_contexts, sort_and_paginate_catalog_products,
)
from app.services.storefront_catalog_query import (
    normalize_catalog_sort as _normalize_catalog_sort,
    normalize_catalog_text as _normalize_catalog_text,
    slugify_catalog_text as _slugify_catalog_text,
    normalize_product_type_label as _normalize_product_type_label,
    parse_multi_query_param as _parse_multi_query_param,
    parse_uuid_query_list as _parse_uuid_query_list,
)
from app.services.storefront_catalog_public_query import build_public_catalog_query
from app.services.storefront_catalog_relations import (
    attach_public_catalog_relations,
    attach_visible_product_images,
)
from app.services.storefront_simple_catalog import (
    get_storefront_stock_map as _get_storefront_stock_map,
    read_simple_public_catalog as _read_simple_public_catalog,
)
from app.services.storefront_fulfillment import (
    resolve_storefront_fulfillment_warehouse as _resolve_storefront_fulfillment_warehouse,
    resolve_default_user_for_company as _resolve_default_user_for_company,
)
from app.services.inventory_stock import lock_sale_inventory
from app.services.storefront_promotions import (
    apply_promotion,
    consume_code_usage,
    get_storefront_promotion_by_code,
    load_storefront_promotion_context,
)
from app.models.storefront import (
    PublishedProduct,
    StoreCollection,
    StoreCollectionRule,
    StoreCollectionProduct,
    StoreNavigationItem,
    StorePaymentGateway,
    StorefrontShippingDestination,
    StorefrontShippingMethod,
    StorefrontShippingRule,
    Storefront,
    StorefrontDomain,
    StorefrontOrder,
)
from app.models.storefront_promotion import StorefrontPromotion
from app.models.storefront_theme import (
    StorefrontThemeDocument as StorefrontThemeDocumentModel,
    StorefrontThemeRevision as StorefrontThemeRevisionModel,
)
from app.models.storefront_media import StorefrontMediaAsset
from app.services.image_upload import save_image_upload, upload_root
from app.schemas import storefront as schemas
from app.services.storefront_theme import (
    build_cart_document,
    build_collection_document,
    build_home_document,
    build_pages_document,
    build_product_document,
    build_search_document,
    component_registry,
    normalize_collection_document,
    normalize_cart_document,
    normalize_home_document,
    normalize_pages_document,
    normalize_product_document,
    normalize_search_document,
    validate_template_key,
)
from app.services.storefront_gateway_validation import (
    ADDI_MINIMUM_AMOUNT_COP,
    SUPPORTED_PUBLIC_PAYMENT_PROVIDERS,
    _gateway_checkout_flow,
    _validate_payment_gateway_provider,
    _validate_addi_checkout_amount,
    _validate_gateway_checkout_configuration,
)
from app.services.storefront_payment_payloads import (
    build_addi_application_payload,
    GatewayPayloadError,
    build_mercadopago_preference,
    build_payu_checkout_payload,
    build_sistecredito_redirect,
    build_wompi_checkout_payload,
)
from app.services.storefront_gateway_http import request_gateway
from app.services.storefront_payment_flows import (
    PaymentFlowError,
    build_sandbox_checkout_fallback,
    prepare_local_payment_flow,
)
from app.services.storefront_notifications import build_payment_status_email, build_shipping_quote_email
from app.services.storefront_provider_clients import (
    PaymentProviderError,
    create_addi_checkout_url,
    create_mercadopago_checkout_url,
    fetch_wompi_transaction,
)
from app.services.storefront_quote_tokens import (
    _create_shipping_quote_resume_token, _validate_shipping_quote_resume_token,
)
from app.services.storefront_checkout_totals import (
    _resolve_public_checkout_adjustments, _calculate_checkout_tax,
)
from app.services.storefront_checkout import normalize_checkout_settings
from app.services.storefront_checkout_response import build_checkout_order_response as _build_checkout_order_response
from app.services.storefront_checkout_validation import checkout_details_error
from app.services.storefront_checkout_orders import (
    find_idempotent_checkout_order,
    lock_storefront_checkout_order_for_payment,
)
from app.services.storefront_branding import serialize_public_branding as _serialize_public_branding
from app.services.storefront_whatsapp import (
    build_whatsapp_order_message as _build_whatsapp_order_message,
    format_whatsapp_money as _format_whatsapp_money,
)
from app.services.storefront_order_status import map_sale_status_to_order_status as _map_sale_status_to_order_status
from app.services.storefront_purchase_receipts import (
    create_purchase_tracking_token, verify_purchase_tracking_token,
)
from app.services.storefront_catalog import (
    serialize_public_product as _serialize_public_product,
    public_product_starting_price as _public_product_starting_price,
    safe_float as _safe_float,
)
from app.services.storefront_shipping_import import (
    SHIPPING_IMPORT_MAX_BYTES, ShippingImportError, read_shipping_import,
    parse_shipping_import_row, shipping_destination_name_key as _shipping_destination_name_key,
)
from app.services.storefront_shipping import (
    ensure_default_shipping_configuration,
    validate_shipping_rule_values,
)
from app.services.pricing import ProductPricing, load_price_list_context, resolve_price, resolve_product_pricing
from app.core.credential_crypto import SENSITIVE_GATEWAY_CONFIG_KEYS
from app.services.storefront_tracking import (
    enqueue_storefront_purchase_tracking,
    enqueue_storefront_tracking_event,
)
from app.services.storefront_operation_exceptions import (
    build_integration_failure_exception as _build_integration_failure_exception,
    build_late_payment_approval_exception as _build_late_payment_approval_exception,
    build_storefront_order_exception as _build_storefront_order_exception,
    select_late_payment_approval_events as _select_late_payment_approval_events,
)
from app.services.storefront_public_assets import (
    contains_public_asset as _contains_public_asset_service,
    normalize_public_asset_url as _normalize_public_asset_url_service,
    resolve_public_asset_path as _resolve_public_asset_path_service,
)
from app.services.storefront_domains import (
    domain_verification_record as _domain_verification_record_service,
    domain_verification_value as _domain_verification_value_service,
    normalize_custom_domain as _normalize_custom_domain_service,
    serialize_domain as _serialize_domain_service,
)
from app.services.storefront_identifiers import (
    RESERVED_STOREFRONT_SUBDOMAINS,
    available_storefront_slug as _available_storefront_slug,
    available_storefront_subdomain as _available_storefront_subdomain,
    slugify_storefront as _slugify_storefront,
)
from app.services.storefront_collections import (
    COLLECTION_RULE_OPERATORS,
    validate_collection_rule,
    preview_collection_rules,
    reconcile_automated_collections,
    reconcile_products_collections,
)

router = APIRouter()


@router.get("/operations/exceptions")
async def get_storefront_operation_exceptions(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> dict[str, Any]:
    """Return unresolved storefront payment/shipping and integration issues for this tenant."""
    order_result = await db.execute(
        select(StorefrontOrder, Sale.status, Sale.total)
        .join(Sale, Sale.id == StorefrontOrder.sale_id)
        .where(
            StorefrontOrder.company_id == current_user.company_id,
            or_(
                StorefrontOrder.payment_status == "approved_stock_unavailable",
                StorefrontOrder.shipping_quote_required.is_(True),
            ),
        )
        .order_by(StorefrontOrder.created_at.desc())
        .limit(100)
    )
    exceptions: list[dict[str, Any]] = []
    for order, sale_status, sale_total in order_result.all():
        exceptions.append(_build_storefront_order_exception(order, sale_status, sale_total))

    # The webhook already writes a durable audit event when a provider approves
    # a terminal payment. Dedupe repeated callback warnings by sale in this view.
    audit_rows = (await db.execute(
        select(AuditLog).where(
            AuditLog.company_id == current_user.company_id,
            AuditLog.action == "PAYMENT_STATUS_IGNORED",
            AuditLog.entity_type == "Sale",
        ).order_by(AuditLog.created_at.desc()).limit(200)
    )).scalars().all()
    known_sales = {item["sale_id"] for item in exceptions}
    late_approval_events = _select_late_payment_approval_events(audit_rows, known_sales)

    candidate_event_ids = [str(event.id) for event, *_ in late_approval_events if getattr(event, "id", None)]
    resolved_result = await db.execute(
        select(AuditLog.entity_id).where(
            AuditLog.company_id == current_user.company_id,
            AuditLog.action == "LATE_PAYMENT_ALERT_RESOLVED",
            AuditLog.entity_type == "LatePaymentResolution",
            AuditLog.entity_id.in_(candidate_event_ids),
        )
    )
    resolved_event_ids = set(resolved_result.scalars().all())
    for event, details, metadata, received, sale_id in late_approval_events:
        if str(event.id) in resolved_event_ids or sale_id in known_sales:
            continue
        known_sales.add(sale_id)
        exceptions.append(
            _build_late_payment_approval_exception(event, details, metadata, received, sale_id)
        )

    recovered_run = IntegrationSyncRun.__table__.alias("recovered_integration_sync_run")
    run_rows = (await db.execute(
        select(IntegrationSyncRun, IntegrationSource.name)
        .join(IntegrationSource, IntegrationSource.id == IntegrationSyncRun.source_id)
        .where(
            IntegrationSource.company_id == current_user.company_id,
            IntegrationSyncRun.status.in_(["FAILED", "ERROR"]),
            ~exists(
                select(1).select_from(recovered_run).where(
                    recovered_run.c.source_id == IntegrationSyncRun.source_id,
                    recovered_run.c.sync_type == IntegrationSyncRun.sync_type,
                    recovered_run.c.status == "SUCCESS",
                    recovered_run.c.created_at >= IntegrationSyncRun.created_at,
                )
            ),
        )
        .order_by(IntegrationSyncRun.created_at.desc())
        .limit(30)
    )).all()
    integration_failures = [
        _build_integration_failure_exception(run, source_name)
        for run, source_name in run_rows
    ]

    return {
        "storefront_exceptions": exceptions[:100],
        "integration_failures": integration_failures,
        "storefront_exception_count": len(exceptions),
        "integration_failure_count": len(integration_failures),
    }


@router.post("/operations/orders/{sale_id}/shipping-quote")
async def quote_storefront_shipping(
    sale_id: uuid.UUID,
    payload: schemas.StorefrontShippingQuoteRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_sales")),
) -> dict[str, Any]:
    """Price quoted freight atomically and return a short-lived customer payment link."""
    sale = await db.scalar(
        select(Sale).where(
            Sale.id == sale_id,
            Sale.company_id == current_user.company_id,
            Sale.origin_channel == "STOREFRONT",
        ).with_for_update()
    )
    if not sale:
        raise HTTPException(status_code=404, detail="El pedido ecommerce no existe.")
    storefront_order = await db.scalar(
        select(StorefrontOrder)
        .options(selectinload(StorefrontOrder.storefront))
        .where(
            StorefrontOrder.sale_id == sale.id,
            StorefrontOrder.company_id == current_user.company_id,
            StorefrontOrder.is_active == True,
        )
        .with_for_update()
    )
    if not storefront_order or not storefront_order.storefront:
        raise HTTPException(status_code=404, detail="El pedido no tiene una orden de tienda activa.")
    if not storefront_order.shipping_quote_required or sale.status != SaleStatus.QUOTE:
        raise HTTPException(status_code=409, detail="Este pedido ya no espera una cotización de envío.")

    primary_domain = await db.scalar(
        select(StorefrontDomain.domain).where(
            StorefrontDomain.storefront_id == storefront_order.storefront_id,
            StorefrontDomain.company_id == current_user.company_id,
            StorefrontDomain.is_active == True,
            StorefrontDomain.is_primary == True,
            StorefrontDomain.is_verified == True,
        ).limit(1)
    )
    storefront_base = (
        f"https://{primary_domain.strip().lower()}"
        if primary_domain
        else (_storefront_preview_url(storefront_order.storefront) or "").rstrip("/")
    )
    if not storefront_base:
        raise HTTPException(status_code=409, detail="Configura una URL pública para la tienda antes de enviar el enlace de pago.")

    shipping_amount = float(payload.shipping_amount)
    tax = _calculate_checkout_tax(
        storefront_order.storefront,
        float(sale.subtotal or 0),
        float(sale.discount or 0),
        shipping_amount,
    )
    total = max(0.0, float(sale.subtotal or 0) - float(sale.discount or 0) + shipping_amount + tax)
    if storefront_order.payment_provider == "addi":
        _validate_addi_checkout_amount(storefront_order.currency, total)

    sale.shipping_cost = shipping_amount
    sale.tax = tax
    sale.total = total
    sale.updated_by_id = current_user.id
    storefront_order.shipping_quote_required = False
    storefront_order.quote_resume_required = True
    storefront_order.payment_status = "quoted"
    storefront_order.payment_pending_until = datetime.now(timezone.utc) + timedelta(days=7)
    storefront_order.updated_by_id = current_user.id
    db.add(Payment(
        sale_id=sale.id,
        method=storefront_order.payment_provider,
        amount=total,
        reference=None,
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    ))
    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=current_user.company_id,
        event_type="SHIPPING_QUOTED",
        title="Envío cotizado",
        description=f"Costo de envío registrado: {shipping_amount:.2f} {storefront_order.currency}.",
        status="pending",
        provider=storefront_order.payment_provider,
        metadata={"shipping_amount": shipping_amount, "tax": tax, "total": total, "note": payload.note},
        user_id=current_user.id,
    )
    resume_token = _create_shipping_quote_resume_token(storefront_order.storefront_id, sale.id, total)
    resume_query = urlencode({
        'order_id': str(sale.id),
        'storefront_id': str(storefront_order.storefront_id),
        'resume_quote': '1',
        'payment_provider': storefront_order.payment_provider,
    })
    resume_url = f"{storefront_base}/checkout/success?{resume_query}#quote_resume_token={quote(resume_token, safe='')}"
    db.add_all((sale, storefront_order))
    await db.commit()
    email_sent = await _send_storefront_shipping_quote_email(storefront_order, resume_url)
    return {
        "sale_id": str(sale.id),
        "shipping": shipping_amount,
        "tax": tax,
        "total": total,
        "currency": storefront_order.currency,
        "payment_status": storefront_order.payment_status,
        "resume_expires_at": storefront_order.payment_pending_until.isoformat(),
        "resume_url": resume_url,
        "notification_attempted": email_sent,
    }


@router.post("/operations/exceptions/payment-events/{audit_event_id}/resolve")
async def resolve_late_payment_alert(
    audit_event_id: uuid.UUID,
    payload: schemas.StorefrontLatePaymentResolutionRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> dict[str, Any]:
    """Close only the operational alert; never mutate payment, sale, or stock."""
    source_event = await db.scalar(
        select(AuditLog).where(
            AuditLog.id == audit_event_id,
            AuditLog.company_id == current_user.company_id,
            AuditLog.action == "PAYMENT_STATUS_IGNORED",
            AuditLog.entity_type == "Sale",
        ).with_for_update()
    )
    if not source_event:
        raise HTTPException(status_code=404, detail="La excepción de pago no existe.")
    source_details = source_event.details or {}
    metadata = source_details.get("metadata") or {}
    if str(metadata.get("received") or "").lower() not in {"approved", "approved_partial"}:
        raise HTTPException(status_code=409, detail="El evento no corresponde a una aprobación tardía pendiente.")

    existing_resolution = await db.scalar(
        select(AuditLog).where(
            AuditLog.company_id == current_user.company_id,
            AuditLog.action == "LATE_PAYMENT_ALERT_RESOLVED",
            AuditLog.entity_type == "LatePaymentResolution",
            AuditLog.entity_id == str(source_event.id),
        )
    )
    if existing_resolution:
        return {
            "resolved": True,
            "audit_event_id": str(source_event.id),
            "resolution_event_id": str(existing_resolution.id),
            "note": (existing_resolution.details or {}).get("note"),
        }

    resolution = AuditLog(
        user_id=current_user.id,
        company_id=current_user.company_id,
        action="LATE_PAYMENT_ALERT_RESOLVED",
        entity_type="LatePaymentResolution",
        entity_id=str(source_event.id),
        details={"sale_id": source_event.entity_id, "note": payload.note.strip()},
        created_at=datetime.now(timezone.utc),
    )
    db.add(resolution)
    await db.commit()
    await db.refresh(resolution)
    return {
        "resolved": True,
        "audit_event_id": str(source_event.id),
        "resolution_event_id": str(resolution.id),
        "note": payload.note.strip(),
    }

PUBLIC_STOREFRONT_CACHE_MAX_AGE = 60
PUBLIC_CATALOG_CACHE_MAX_AGE = 15



def _set_public_cache_headers(response: Response, preview_token: str | None, max_age: int) -> None:
    response.headers["Cache-Control"] = (
        "private, no-store"
        if preview_token
        else f"public, max-age={max_age}, s-maxage={max_age}, stale-while-revalidate={max_age * 2}"
    )


logger = logging.getLogger(__name__)

# Providers that have a complete checkout path in this application. New
# providers must add a signed intent and payment-status verification before
# being exposed to customers.

# Keep authenticated media reads/deletes aligned with the same shared static
# volume used by the upload service (/app/static in production).
STATIC_ASSET_ROOT = upload_root().parent
MAX_STOREFRONT_MEDIA_ASSETS = 200


def _platform_storefront_host_and_port() -> tuple[str, int | None]:
    raw_value = (settings.PLATFORM_STOREFRONT_DOMAIN or "").strip().lower().rstrip(".")
    if not raw_value:
        return "", None
    try:
        parsed = urlsplit(raw_value if "://" in raw_value else f"//{raw_value}")
        host = (parsed.hostname or "").rstrip(".")
        port = parsed.port
    except ValueError:
        return "", None
    if (
        not host
        or not re.fullmatch(r"[a-z0-9.-]+", host)
        or parsed.username
        or parsed.password
        or parsed.query
        or parsed.fragment
        or parsed.path not in {"", "/"}
    ):
        return "", None
    return host, port


def _normalize_public_asset_url(value: Any) -> str | None:
    return _normalize_public_asset_url_service(value)


def _contains_public_asset(value: Any, asset_url: str) -> bool:
    return _contains_public_asset_service(value, asset_url)


def _resolve_public_asset_path(asset_path: str) -> tuple[str, Path]:
    result = _resolve_public_asset_path_service(asset_path, STATIC_ASSET_ROOT)
    if result is None:
        raise HTTPException(status_code=404, detail="Asset not found")
    return result


async def _public_asset_is_referenced(
    db: AsyncSession,
    storefront: Storefront,
    asset_url: str,
    preview_token: str | None = None,
) -> bool:
    published_reference = await db.scalar(
        select(Product.id)
        .join(PublishedProduct, PublishedProduct.product_id == Product.id)
        .outerjoin(ProductImage, ProductImage.product_id == Product.id)
        .where(
            PublishedProduct.storefront_id == storefront.id,
            PublishedProduct.company_id == storefront.company_id,
            PublishedProduct.is_active == True,
            PublishedProduct.is_published == True,
            or_(
                Product.image_url == asset_url,
                ProductImage.image_url == asset_url,
            ),
        )
        .limit(1)
    )
    if published_reference:
        return True

    collection_reference = await db.scalar(
        select(StoreCollection.id).where(
            StoreCollection.storefront_id == storefront.id,
            StoreCollection.company_id == storefront.company_id,
            StoreCollection.is_active == True,
            StoreCollection.image_url == asset_url,
        ).limit(1)
    )
    if collection_reference:
        return True

    media_reference = await db.scalar(
        select(StorefrontMediaAsset.id).where(
            StorefrontMediaAsset.storefront_id == storefront.id,
            StorefrontMediaAsset.company_id == storefront.company_id,
            StorefrontMediaAsset.storage_path == asset_url,
            StorefrontMediaAsset.is_active == True,
        ).limit(1)
    )
    if media_reference:
        return True

    theme_document = await db.scalar(
        select(StorefrontThemeDocumentModel).where(
            StorefrontThemeDocumentModel.storefront_id == storefront.id,
            StorefrontThemeDocumentModel.company_id == storefront.company_id,
            StorefrontThemeDocumentModel.template_key == "home",
            StorefrontThemeDocumentModel.is_active == True,
        )
    )
    if theme_document:
        if _contains_public_asset(theme_document.published_document, asset_url):
            return True
        preview_claims = auth.get_storefront_preview_claims(preview_token) if preview_token else None
        if preview_claims and preview_claims[:2] == (storefront.id, storefront.company_id):
            if _contains_public_asset(theme_document.draft_document, asset_url):
                return True

    company = await _get_company_for_storefront(db, storefront)
    return any(
        _contains_public_asset(value, asset_url)
        for value in (
            company.logo_url if company else None,
            storefront.theme_settings,
            storefront.checkout_settings,
            storefront.seo_settings,
        )
    )
def _normalize_custom_domain(value: str) -> str:
    """Accept a host only; never a URL, wildcard, port, or local address."""
    try:
        return _normalize_custom_domain_service(value)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _domain_verification_record(domain: str) -> str:
    return _domain_verification_record_service(domain)


def _domain_verification_value(token: str) -> str:
    return _domain_verification_value_service(token)


def _serialize_domain(domain: StorefrontDomain) -> schemas.StorefrontDomain:
    return _serialize_domain_service(
        domain,
        response_factory=schemas.StorefrontDomain,
        record_builder=_domain_verification_record,
        value_builder=_domain_verification_value,
    )


async def _ensure_domain_verification_token(domain: StorefrontDomain) -> bool:
    if domain.verification_token:
        return False
    domain.verification_token = secrets.token_urlsafe(24)
    domain.is_verified = False
    domain.verified_at = None
    domain.provisioning_status = "PENDING_VERIFICATION"
    domain.provisioning_attempts = 0
    domain.provisioning_error = None
    domain.provisioning_next_attempt_at = None
    return True


async def _verify_domain_txt_record(domain: StorefrontDomain) -> bool:
    if not domain.verification_token:
        return False
    expected = _domain_verification_value(domain.verification_token)

    def resolve_txt() -> list[str]:
        resolver = dns.resolver.Resolver(configure=True)
        resolver.timeout = 3
        resolver.lifetime = 5
        answers = resolver.resolve(_domain_verification_record(domain.domain), "TXT")
        return [b"".join(answer.strings).decode("utf-8") for answer in answers]

    try:
        records = await asyncio.to_thread(resolve_txt)
    except (dns.exception.DNSException, UnicodeDecodeError):
        return False
    return expected in records


async def _get_storefront_order_for_payment_webhook(
    db: AsyncSession,
    storefront_id: uuid.UUID,
    sale_id: uuid.UUID,
    provider: str,
) -> StorefrontOrder:
    storefront_order = await db.scalar(
        select(StorefrontOrder)
        .options(
            selectinload(StorefrontOrder.sale).selectinload(Sale.items).selectinload(SaleItem.product),
            selectinload(StorefrontOrder.storefront),
        )
        .where(
            StorefrontOrder.storefront_id == storefront_id,
            StorefrontOrder.sale_id == sale_id,
            StorefrontOrder.is_active == True,
        )
        .with_for_update()
    )
    if not storefront_order or not storefront_order.sale or not storefront_order.storefront:
        raise HTTPException(status_code=404, detail="Checkout order not found")
    if storefront_order.payment_provider != provider:
        raise HTTPException(status_code=400, detail="Payment provider does not match the checkout order")
    return storefront_order


async def _apply_gateway_payment_status(
    db: AsyncSession,
    storefront_order: StorefrontOrder,
    provider: str,
    status: str,
    transaction_id: str,
    *,
    source: str = "webhook",
) -> str:
    """Persist a verified provider result and safely confirm inventory once."""
    sale = storefront_order.sale
    if not sale:
        raise HTTPException(status_code=404, detail="Checkout order not found")
    normalized_status = status.lower()
    previous_status = (storefront_order.payment_status or "").lower()
    if should_ignore_payment_status_update(previous_status, normalized_status):
        ignored_details = describe_ignored_payment_status_update(previous_status, normalized_status)
        await log_sale_event(
            db,
            sale_id=str(sale.id),
            company_id=str(sale.company_id),
            event_type="PAYMENT_STATUS_IGNORED",
            title=ignored_details["title"],
            description=ignored_details["description"],
            status="warning",
            provider=provider,
            reference=transaction_id,
            metadata={"current": previous_status, "received": normalized_status},
        )
        await db.commit()
        return "ignored"
    payment = await db.scalar(
        select(Payment).where(
            Payment.sale_id == sale.id,
            Payment.method == provider,
            Payment.is_active == True,
        )
    )
    if payment:
        payment.reference = transaction_id
        db.add(payment)

    storefront_order.payment_status = normalized_status
    if normalized_status in {"approved", "approved_partial"}:
        if not await _reserve_storefront_sale(db, sale):
            storefront_order.payment_status = "approved_stock_unavailable"
    elif normalized_status in {"declined", "cancelled", "expired", "rejected"} and sale.status in {
        SaleStatus.DRAFT,
        SaleStatus.QUOTE,
        SaleStatus.CONFIRMED,
    }:
        await _cancel_storefront_sale_and_release_reservation(db, sale)

    final_status = (storefront_order.payment_status or normalized_status).lower()
    if final_status in {"approved", "approved_partial", "approved_stock_unavailable", *REJECTED_PAYMENT_STATUSES}:
        storefront_order.quote_resume_required = False
    if previous_status != final_status:
        await log_sale_event(
            db,
            sale_id=str(sale.id),
            company_id=str(sale.company_id),
            event_type="PAYMENT_STATUS_UPDATED",
            title="Estado de pago actualizado",
            description=f"El proveedor reportó el pago como {final_status.upper()}.",
            status="success" if final_status in {"approved", "approved_partial"} else "warning" if final_status in {"declined", "cancelled", "expired", "rejected"} else "pending",
            provider=provider,
            reference=transaction_id,
            metadata={"from": previous_status or "none", "to": final_status},
        )

    if previous_status not in {"approved", "approved_partial", "approved_stock_unavailable"} and final_status in {
        "approved",
        "approved_partial",
        "approved_stock_unavailable",
    }:
        enqueue_storefront_purchase_tracking(
            db,
            storefront_order,
            sale,
            source=f"{provider}_{source}",
            transaction_id=transaction_id,
        )

    db.add(storefront_order)
    db.add(sale)
    await db.commit()
    if previous_status != storefront_order.payment_status and storefront_order.payment_status in {
        "approved",
        "approved_stock_unavailable",
        "declined",
        "rejected",
        "cancelled",
        "expired",
    }:
        await _send_storefront_payment_status_email(storefront_order)
    return storefront_order.payment_status


async def _send_storefront_payment_status_email(storefront_order: StorefrontOrder) -> None:
    """Best-effort customer notification; payment persistence must never depend on SMTP."""
    storefront = storefront_order.storefront
    sale = storefront_order.sale
    if not storefront or not sale or not storefront_order.customer_email:
        return
    subject, html_content = build_payment_status_email(storefront_order)
    try:
        await EmailService.send_email(storefront_order.customer_email, subject, html_content)
    except Exception:
        # EmailService logs the provider failure. The gateway acknowledgement
        # must stay successful so providers do not repeat a settled payment.
        return


async def _send_storefront_shipping_quote_email(
    storefront_order: StorefrontOrder,
    resume_url: str,
) -> bool:
    """Notify the buyer after a durable quote; SMTP failure never rolls it back."""
    if not storefront_order.customer_email:
        return False
    storefront = storefront_order.storefront
    sale = storefront_order.sale
    if not storefront or not sale:
        return False
    subject, html_content = build_shipping_quote_email(storefront_order, resume_url)
    try:
        await EmailService.send_email(storefront_order.customer_email, subject, html_content)
        return True
    except Exception:
        return False


async def _get_company_for_storefront(db: AsyncSession, storefront: Storefront) -> Company | None:
    if not storefront.company_id:
        return None
    result = await db.execute(
        select(Company).where(
            Company.id == storefront.company_id,
            Company.is_active == True,
        )
    )
    return result.scalars().first()


def _serialize_public_account_user(
    account: StorefrontCustomerAccount,
) -> schemas.PublicStorefrontAccountUser:
    return schemas.PublicStorefrontAccountUser(
        id=account.id,
        email=account.email,
        full_name=account.full_name,
        created_at=account.created_at,
    )


async def _get_current_storefront_customer(
    storefront_id: uuid.UUID,
    db: AsyncSession,
    current_account: StorefrontCustomerAccount,
) -> tuple[Storefront, StorefrontCustomerAccount]:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    if current_account.storefront_id != storefront.id:
        raise HTTPException(status_code=403, detail="Storefront account access denied")
    return storefront, current_account


def _create_storefront_access_token(
    account: StorefrontCustomerAccount,
    storefront: Storefront,
) -> str:
    expires = timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    return auth.create_access_token(
        data={
            "sub": str(account.id),
            "customer_account_id": str(account.id),
            "scope": "storefront",
            "storefront_id": str(storefront.id),
        },
        expires_delta=expires,
    )


def _extract_note_value(notes: str | None, key: str) -> str | None:
    if not notes:
        return None
    prefix = f"{key}="
    for part in notes.split(" | "):
        if part.startswith(prefix):
            value = part[len(prefix):].strip()
            return value or None
    return None


def _normalize_checkout_text(value: Any) -> str | None:
    return _safe_string(value)


async def _get_storefront_customer_account_by_email(
    db: AsyncSession,
    storefront: Storefront,
    email: str | None,
) -> StorefrontCustomerAccount | None:
    normalized_email = _safe_string(email)
    if not normalized_email:
        return None

    result = await db.execute(
        select(StorefrontCustomerAccount).where(
            StorefrontCustomerAccount.storefront_id == storefront.id,
            func.lower(StorefrontCustomerAccount.email) == normalized_email.lower(),
            StorefrontCustomerAccount.is_active == True,
        )
    )
    return result.scalars().first()


async def _get_or_create_storefront_client(
    db: AsyncSession,
    storefront: Storefront,
    payload: schemas.PublicCheckoutCreateOrderRequest,
) -> Client | None:
    email = payload.customer.email.strip().lower()
    if not email:
        return None

    result = await db.execute(
        select(Client).where(
            Client.company_id == storefront.company_id,
            Client.email == email,
            Client.is_active == True,
        )
    )
    client = result.scalars().first()
    full_name = payload.customer.full_name.strip()

    if client:
        client.name = full_name
        client.phone = payload.customer.phone or client.phone
        client.tax_id = payload.customer.document_id or client.tax_id
        client.address = payload.address.line1 or client.address
        db.add(client)
        await db.flush()
        return client

    client = Client(
        name=full_name,
        email=email,
        phone=payload.customer.phone,
        tax_id=payload.customer.document_id,
        address=payload.address.line1,
        status="active",
        notes="Auto-created from storefront checkout",
        company_id=storefront.company_id,
    )
    db.add(client)
    await db.flush()
    return client


def _storefront_reset_link(storefront: Storefront, token: str) -> str:
    base_url = settings.FRONTEND_URL.rstrip("/")
    platform_domain, platform_port = _platform_storefront_host_and_port()
    subdomain = (storefront.subdomain or "").strip().lower().strip(".")
    if platform_domain and subdomain:
        scheme = "http" if platform_domain in {"localhost", "127.0.0.1"} else "https"
        port_suffix = f":{platform_port}" if platform_port else ""
        base_url = f"{scheme}://{subdomain}.{platform_domain}{port_suffix}"
    return f"{base_url}/password/reset?token={token}&storefront_id={storefront.id}"


def _serialize_admin_published_product(published_product: PublishedProduct) -> schemas.PublishedProduct:
    base_price = None
    if published_product.product and published_product.product.price is not None:
        base_price = float(published_product.product.price)

    return schemas.PublishedProduct(
        id=published_product.id,
        storefront_id=published_product.storefront_id,
        product_id=published_product.product_id,
        slug=published_product.slug,
        is_published=published_product.is_published,
        is_featured=published_product.is_featured,
        sort_order=published_product.sort_order,
        seo_title=published_product.seo_title,
        seo_description=published_product.seo_description,
        base_price=base_price,
        product_name=published_product.product.name if published_product.product else None,
        product_description=published_product.product.description if published_product.product else None,
        company_id=published_product.company_id,
        created_at=published_product.created_at,
        updated_at=published_product.updated_at,
        is_active=published_product.is_active,
    )


async def _resolve_public_category_ids(
    db: AsyncSession,
    storefront: Storefront,
    values: list[str],
) -> set[uuid.UUID]:
    """Resolve category UUIDs and human-readable category slugs.

    Category records predate public storefront slugs, so old URLs contain the
    category UUID. New URLs use a slug derived from the category name while
    this resolver keeps both representations valid.
    """
    resolved_ids: set[uuid.UUID] = set()
    readable_filters: set[str] = set()
    for value in values:
        try:
            resolved_ids.add(uuid.UUID(value))
        except ValueError:
            readable_filters.add(_normalize_catalog_text(value))
            readable_filters.add(_slugify_catalog_text(value))

    if not readable_filters:
        return resolved_ids

    category_result = await db.execute(
        select(Category.id, Category.name).where(
            Category.is_active == True,
            or_(
                Category.company_id == storefront.company_id,
                Category.company_id.is_(None),
            ),
        )
    )
    for category_id, category_name in category_result.all():
        if (
            _normalize_catalog_text(category_name) in readable_filters
            or _slugify_catalog_text(category_name) in readable_filters
        ):
            resolved_ids.add(category_id)

    return resolved_ids


async def _get_public_storefront_by_id(
    db: AsyncSession,
    storefront_id: uuid.UUID,
    preview_token: str | None = None,
) -> Storefront:
    preview_claims = auth.get_storefront_preview_claims(preview_token) if preview_token else None
    preview_storefront_id = preview_claims[0] if preview_claims else None
    preview_company_id = preview_claims[1] if preview_claims else None
    result = await db.execute(
        select(Storefront).where(
            Storefront.id == storefront_id,
            Storefront.is_active == True,
            public_ecommerce_enabled(),
            or_(
                Storefront.is_enabled == True,
                and_(
                    Storefront.id == preview_storefront_id,
                    Storefront.company_id == preview_company_id,
                ),
            ),
        )
    )
    storefront = result.scalars().first()
    if not storefront:
        raise HTTPException(status_code=404, detail="Storefront not found")
    return storefront


async def _get_public_storefront_by_subdomain(
    db: AsyncSession,
    subdomain: str,
    preview_token: str | None = None,
) -> Storefront:
    normalized_subdomain = subdomain.strip().lower()
    if not normalized_subdomain:
        raise HTTPException(status_code=404, detail="Storefront not found")

    preview_claims = auth.get_storefront_preview_claims(preview_token) if preview_token else None
    preview_storefront_id = preview_claims[0] if preview_claims else None
    preview_company_id = preview_claims[1] if preview_claims else None
    result = await db.execute(
        select(Storefront).where(
            Storefront.subdomain == normalized_subdomain,
            Storefront.is_active == True,
            public_ecommerce_enabled(),
            or_(
                Storefront.is_enabled == True,
                and_(
                    Storefront.id == preview_storefront_id,
                    Storefront.company_id == preview_company_id,
                ),
            ),
        )
    )
    storefront = result.scalars().first()
    if not storefront:
        raise HTTPException(status_code=404, detail="Storefront not found")
    return storefront


async def _get_public_storefront_by_domain(
    db: AsyncSession,
    domain: str,
    preview_token: str | None = None,
) -> Storefront:
    normalized_domain = domain.strip().lower().split(":", 1)[0]
    if not normalized_domain:
        raise HTTPException(status_code=404, detail="Storefront not found")

    preview_claims = auth.get_storefront_preview_claims(preview_token) if preview_token else None
    preview_storefront_id = preview_claims[0] if preview_claims else None
    preview_company_id = preview_claims[1] if preview_claims else None
    result = await db.execute(
        select(Storefront)
        .join(StorefrontDomain, StorefrontDomain.storefront_id == Storefront.id)
        .where(
            StorefrontDomain.domain == normalized_domain,
            StorefrontDomain.is_active == True,
            StorefrontDomain.is_verified == True,
            Storefront.is_active == True,
            public_ecommerce_enabled(),
            or_(
                Storefront.is_enabled == True,
                and_(
                    Storefront.id == preview_storefront_id,
                    Storefront.company_id == preview_company_id,
                ),
            ),
        )
    )
    storefront = result.scalars().first()
    if not storefront:
        raise HTTPException(status_code=404, detail="Storefront not found")
    return storefront


async def _primary_public_domain(db: AsyncSession, storefront_id: uuid.UUID) -> str | None:
    return await db.scalar(select(StorefrontDomain.domain).where(
        StorefrontDomain.storefront_id == storefront_id, StorefrontDomain.is_active.is_(True),
        StorefrontDomain.is_verified.is_(True), StorefrontDomain.is_primary.is_(True),
        StorefrontDomain.provisioning_status == "ACTIVE",
    ).order_by(StorefrontDomain.domain).limit(1))


async def _get_storefront_for_certificate_by_subdomain(
    db: AsyncSession,
    subdomain: str,
) -> Storefront:
    """Authorize TLS for known active stores, including unpublished previews."""
    normalized_subdomain = subdomain.strip().lower()
    result = await db.execute(
        select(Storefront).where(
            Storefront.subdomain == normalized_subdomain,
            Storefront.is_active == True,
            public_ecommerce_enabled(),
        )
    )
    storefront = result.scalars().first()
    if not storefront:
        raise HTTPException(status_code=404, detail="Unknown storefront")
    return storefront


async def _get_storefront_for_certificate_by_domain(
    db: AsyncSession,
    domain: str,
) -> Storefront:
    """Authorize TLS only for a verified domain owned by an active store."""
    normalized_domain = domain.strip().lower().split(":", 1)[0]
    result = await db.execute(
        select(Storefront)
        .join(StorefrontDomain, StorefrontDomain.storefront_id == Storefront.id)
        .where(
            StorefrontDomain.domain == normalized_domain,
            StorefrontDomain.is_active == True,
            StorefrontDomain.is_verified == True,
            Storefront.is_active == True,
            public_ecommerce_enabled(),
        )
    )
    storefront = result.scalars().first()
    if not storefront:
        raise HTTPException(status_code=404, detail="Unknown storefront")
    return storefront


async def _get_public_collection_or_404(
    db: AsyncSession,
    storefront_id: uuid.UUID,
    slug: str,
    preview_token: str | None = None,
) -> StoreCollection:
    await _get_public_storefront_by_id(db, storefront_id, preview_token)
    result = await db.execute(
        select(StoreCollection).where(
            StoreCollection.storefront_id == storefront_id,
            StoreCollection.slug == slug,
            StoreCollection.is_active == True,
            StoreCollection.is_visible == True,
        )
    )
    collection = result.scalars().first()
    if not collection:
        raise HTTPException(status_code=404, detail="Collection not found")
    return collection


async def _get_public_published_product_or_404(
    db: AsyncSession,
    storefront_id: uuid.UUID,
    slug: str,
    preview_token: str | None = None,
) -> PublishedProduct:
    result = await db.execute(
        select(PublishedProduct)
        .options(
            selectinload(PublishedProduct.product).selectinload(Product.images),
            selectinload(PublishedProduct.product).selectinload(Product.category),
            selectinload(PublishedProduct.product).selectinload(Product.brand),
            selectinload(PublishedProduct.product).selectinload(Product.variants),
        )
        .where(
            PublishedProduct.storefront_id == storefront_id,
            PublishedProduct.slug == slug,
            PublishedProduct.is_active == True,
            PublishedProduct.is_published == True,
        )
    )
    published_product = result.scalars().first()
    if not published_product or not published_product.product:
        raise HTTPException(status_code=404, detail="Product not found")
    storefront = await _get_public_storefront_by_id(db, storefront_id, preview_token)
    stock_map = await _get_storefront_stock_map(db, storefront, [published_product.product_id])
    if not _public_product_has_available_stock(published_product.product, stock_map):
        raise HTTPException(status_code=404, detail="Product not found")
    return published_product


async def _get_storefront_or_404(db: AsyncSession, storefront_id: uuid.UUID, company_id: uuid.UUID) -> Storefront:
    result = await db.execute(
        select(Storefront).where(
            Storefront.id == storefront_id,
            Storefront.company_id == company_id,
            Storefront.is_active == True,
        )
    )
    storefront = result.scalars().first()
    if not storefront:
        raise HTTPException(status_code=404, detail="Storefront not found")
    return storefront


def _theme_template_or_422(template_key: str) -> str:
    try:
        return validate_template_key(template_key)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


def _normalize_theme_document(
    template_key: str,
    document: Any,
    theme_settings: dict[str, Any] | None = None,
) -> dict[str, Any]:
    if template_key == "product":
        normalizer = normalize_product_document
    elif template_key == "cart":
        normalizer = normalize_cart_document
    elif template_key == "pages":
        normalizer = normalize_pages_document
    elif template_key == "collection":
        normalizer = normalize_collection_document
    elif template_key == "search":
        normalizer = normalize_search_document
    else:
        normalizer = normalize_home_document
    return normalizer(document, theme_settings)


def _storefront_preview_url(storefront: Storefront) -> str | None:
    platform_domain, platform_port = _platform_storefront_host_and_port()
    subdomain = (storefront.subdomain or "").strip().lower().strip(".")
    if (
        not platform_domain
        or not re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", subdomain)
    ):
        return None
    scheme = "http" if platform_domain in {"localhost", "127.0.0.1"} else "https"
    port_suffix = f":{platform_port}" if platform_port else ""
    return f"{scheme}://{subdomain}.{platform_domain}{port_suffix}/"


def _create_storefront_theme_preview_session(
    storefront: Storefront,
    user_id: uuid.UUID,
    template_key: str = "home",
) -> tuple[str, datetime]:
    expires_delta = timedelta(minutes=15)
    expires_at = datetime.now(timezone.utc) + expires_delta
    token = auth.create_access_token(
        data={
            "sub": str(user_id),
            "scope": "storefront_theme_preview",
            "storefront_id": str(storefront.id),
            "company_id": str(storefront.company_id),
            "template_key": template_key,
            "jti": secrets.token_urlsafe(16),
        },
        expires_delta=expires_delta,
    )
    return token, expires_at


async def _get_theme_document(
    db: AsyncSession,
    storefront: Storefront,
    template_key: str,
    create: bool = False,
    user_id: uuid.UUID | None = None,
    lock: bool = False,
) -> StorefrontThemeDocumentModel | None:
    query = select(StorefrontThemeDocumentModel).where(
        StorefrontThemeDocumentModel.storefront_id == storefront.id,
        StorefrontThemeDocumentModel.company_id == storefront.company_id,
        StorefrontThemeDocumentModel.template_key == template_key,
        StorefrontThemeDocumentModel.is_active == True,
    )
    if lock:
        query = query.with_for_update()
    document = await db.scalar(query)
    if document or not create:
        return document

    if template_key == "product":
        initial = build_product_document(storefront.theme_settings)
    elif template_key == "cart":
        initial = build_cart_document(storefront.theme_settings)
    elif template_key == "pages":
        initial = build_pages_document(storefront.theme_settings)
    elif template_key == "collection":
        initial = build_collection_document(storefront.theme_settings)
    elif template_key == "search":
        initial = build_search_document(storefront.theme_settings)
    else:
        initial = build_home_document(storefront.theme_settings)
    document = StorefrontThemeDocumentModel(
        storefront_id=storefront.id,
        company_id=storefront.company_id,
        template_key=template_key,
        draft_document=initial,
        published_document=initial,
        draft_version=1,
        published_version=1,
        published_at=datetime.now(timezone.utc),
        published_by_id=user_id,
        created_by_id=user_id,
        updated_by_id=user_id,
    )
    db.add(document)
    await db.flush()
    return document


def _serialize_storefront_media_asset(asset: StorefrontMediaAsset) -> schemas.StorefrontMediaAsset:
    return schemas.StorefrontMediaAsset(
        id=asset.id,
        storefront_id=asset.storefront_id,
        company_id=asset.company_id,
        url=asset.storage_path,
        original_filename=asset.original_filename,
        content_type=asset.content_type,
        size_bytes=asset.size_bytes,
        width=asset.width,
        height=asset.height,
        alt_text=asset.alt_text,
        created_at=asset.created_at,
    )


def _safe_media_filename(value: str | None, fallback: str) -> str:
    candidate = Path(value or "").name
    candidate = re.sub(r"[\x00-\x1f\x7f]", "", candidate).strip()
    return (candidate or fallback)[:255]


async def _validate_theme_references(
    db: AsyncSession,
    storefront: Storefront,
    document: dict[str, Any],
) -> None:
    """Ensure visual selectors cannot reference another tenant's catalog."""
    collection_ids: set[uuid.UUID] = set()
    product_ids: set[uuid.UUID] = set()
    for section in document.get("sections", []):
        if not isinstance(section, dict):
            continue
        settings = section.get("settings")
        if not isinstance(settings, dict):
            continue
        for field_name, target in (("collection_ids", collection_ids), ("product_ids", product_ids)):
            values = settings.get(field_name, [])
            if values is None:
                continue
            if not isinstance(values, list) or len(values) > 24:
                raise ValueError(f"La selección {field_name} debe contener como máximo 24 IDs.")
            for value in values:
                try:
                    target.add(uuid.UUID(str(value)))
                except (ValueError, TypeError, AttributeError) as exc:
                    raise ValueError(f"La selección {field_name} contiene un ID inválido.") from exc

    if collection_ids:
        result = await db.execute(
            select(StoreCollection.id).where(
                StoreCollection.id.in_(collection_ids),
                StoreCollection.storefront_id == storefront.id,
                StoreCollection.company_id == storefront.company_id,
                StoreCollection.is_active == True,
                StoreCollection.is_visible == True,
            )
        )
        missing = collection_ids - set(result.scalars().all())
        if missing:
            raise ValueError("Una o más colecciones no pertenecen a esta tienda o ya no están disponibles.")

    if product_ids:
        result = await db.execute(
            select(PublishedProduct.id).where(
                PublishedProduct.id.in_(product_ids),
                PublishedProduct.storefront_id == storefront.id,
                PublishedProduct.company_id == storefront.company_id,
                PublishedProduct.is_active == True,
                PublishedProduct.is_published == True,
            )
        )
        missing = product_ids - set(result.scalars().all())
        if missing:
            raise ValueError("Uno o más productos no pertenecen a esta tienda o ya no están publicados.")


def _serialize_theme_document(
    document: StorefrontThemeDocumentModel,
    theme_settings: dict[str, Any] | None,
    storefront: Storefront | None = None,
) -> schemas.StorefrontThemeDocument:
    if document.template_key == "product":
        normalizer = normalize_product_document
    elif document.template_key == "cart":
        normalizer = normalize_cart_document
    elif document.template_key == "pages":
        normalizer = normalize_pages_document
    elif document.template_key == "collection":
        normalizer = normalize_collection_document
    elif document.template_key == "search":
        normalizer = normalize_search_document
    else:
        normalizer = normalize_home_document
    return schemas.StorefrontThemeDocument(
        id=document.id,
        storefront_id=document.storefront_id,
        company_id=document.company_id,
        template_key=document.template_key,
        draft_document=normalizer(document.draft_document, theme_settings),
        published_document=normalizer(document.published_document, theme_settings),
        draft_version=document.draft_version,
        published_version=document.published_version,
        published_at=document.published_at,
        preview_url=_storefront_preview_url(storefront) if storefront else None,
    )


async def _published_theme_document(
    db: AsyncSession,
    storefront: Storefront,
    template_key: str = "home",
) -> dict[str, Any]:
    document = await _get_theme_document(db, storefront, template_key)
    if not document:
        if template_key == "product":
            return build_product_document(storefront.theme_settings)
        if template_key == "cart":
            return build_cart_document(storefront.theme_settings)
        if template_key == "pages":
            return build_pages_document(storefront.theme_settings)
        if template_key == "collection":
            return build_collection_document(storefront.theme_settings)
        if template_key == "search":
            return build_search_document(storefront.theme_settings)
        return build_home_document(storefront.theme_settings)
    if template_key == "product":
        normalizer = normalize_product_document
    elif template_key == "cart":
        normalizer = normalize_cart_document
    elif template_key == "pages":
        normalizer = normalize_pages_document
    elif template_key == "collection":
        normalizer = normalize_collection_document
    elif template_key == "search":
        normalizer = normalize_search_document
    else:
        normalizer = normalize_home_document
    return normalizer(document.published_document, storefront.theme_settings)


async def _published_theme_documents(
    db: AsyncSession,
    storefront: Storefront,
) -> dict[str, dict[str, Any]]:
    return {
        "home": await _published_theme_document(db, storefront, "home"),
        "product": await _published_theme_document(db, storefront, "product"),
        "cart": await _published_theme_document(db, storefront, "cart"),
        "pages": await _published_theme_document(db, storefront, "pages"),
        "collection": await _published_theme_document(db, storefront, "collection"),
        "search": await _published_theme_document(db, storefront, "search"),
    }


async def _validate_storefront_price_list(db: AsyncSession, price_list_id: uuid.UUID | None, company_id: uuid.UUID) -> None:
    if not price_list_id:
        return
    price_list = await db.scalar(
        select(PriceList).where(
            PriceList.id == price_list_id,
            PriceList.company_id == company_id,
            PriceList.type == "SALE",
            PriceList.is_active.is_(True),
        )
    )
    if not price_list:
        raise HTTPException(status_code=400, detail="La lista seleccionada debe ser una lista de venta activa")


async def _get_collection_or_404(db: AsyncSession, collection_id: uuid.UUID, company_id: uuid.UUID) -> StoreCollection:
    result = await db.execute(
        select(StoreCollection).where(
            StoreCollection.id == collection_id,
            StoreCollection.company_id == company_id,
            StoreCollection.is_active == True,
        )
    )
    collection = result.scalars().first()
    if not collection:
        raise HTTPException(status_code=404, detail="Collection not found")
    return collection


async def _get_published_product_or_404(db: AsyncSession, published_product_id: uuid.UUID, company_id: uuid.UUID) -> PublishedProduct:
    result = await db.execute(
        select(PublishedProduct).where(
            PublishedProduct.id == published_product_id,
            PublishedProduct.company_id == company_id,
            PublishedProduct.is_active == True,
        )
    )
    published_product = result.scalars().first()
    if not published_product:
        raise HTTPException(status_code=404, detail="Published product not found")
    return published_product


async def _get_navigation_item_or_404(db: AsyncSession, navigation_item_id: uuid.UUID, company_id: uuid.UUID) -> StoreNavigationItem:
    result = await db.execute(
        select(StoreNavigationItem).where(
            StoreNavigationItem.id == navigation_item_id,
            StoreNavigationItem.company_id == company_id,
            StoreNavigationItem.is_active == True,
        )
    )
    item = result.scalars().first()
    if not item:
        raise HTTPException(status_code=404, detail="Navigation item not found")
    return item


async def _deactivate_navigation_branch(db: AsyncSession, item: StoreNavigationItem, user_id: uuid.UUID) -> None:
    result = await db.execute(
        select(StoreNavigationItem).where(
            StoreNavigationItem.parent_id == item.id,
            StoreNavigationItem.is_active == True,
        )
    )
    children = result.scalars().all()
    for child in children:
        await _deactivate_navigation_branch(db, child, user_id)

    item.is_active = False
    item.updated_by_id = user_id
    db.add(item)


async def _get_payment_gateway_or_404(db: AsyncSession, gateway_id: uuid.UUID, company_id: uuid.UUID) -> StorePaymentGateway:
    result = await db.execute(
        select(StorePaymentGateway).where(
            StorePaymentGateway.id == gateway_id,
            StorePaymentGateway.company_id == company_id,
            StorePaymentGateway.is_active == True,
        )
    )
    gateway = result.scalars().first()
    if not gateway:
        raise HTTPException(status_code=404, detail="Payment gateway not found")
    return gateway


async def _get_enabled_gateway_for_storefront(
    db: AsyncSession,
    storefront_id: uuid.UUID,
    provider: str,
) -> StorePaymentGateway:
    result = await db.execute(
        select(StorePaymentGateway).where(
            StorePaymentGateway.storefront_id == storefront_id,
            StorePaymentGateway.provider == provider,
            StorePaymentGateway.is_active == True,
            StorePaymentGateway.is_enabled == True,
        )
    )
    gateway = result.scalars().first()
    if not gateway:
        raise HTTPException(status_code=400, detail=f"Payment provider '{provider}' is not active for this storefront")
    if gateway.provider not in SUPPORTED_PUBLIC_PAYMENT_PROVIDERS:
        raise HTTPException(status_code=400, detail=f"Payment provider '{provider}' is not available for checkout")
    return gateway


def _serialize_admin_payment_gateway(gateway: StorePaymentGateway) -> schemas.StorePaymentGateway:
    """Never return private gateway credentials to the Angular administration UI."""
    response = schemas.StorePaymentGateway.model_validate(gateway)
    response.secret_key_encrypted = None
    response.extra_config = {
        key: value
        for key, value in (gateway.extra_config or {}).items()
        if key.lower() not in SENSITIVE_GATEWAY_CONFIG_KEYS
    }
    return response


async def _resolve_default_branch_for_company(db: AsyncSession, company_id: uuid.UUID) -> Branch:
    result = await db.execute(
        select(Branch).where(
            Branch.company_id == company_id,
            Branch.is_active == True,
            Branch.allow_pos == True,
        ).order_by(Branch.created_at.asc())
    )
    branch = result.scalars().first()
    if not branch:
        raise HTTPException(status_code=400, detail="No active branch available to register ecommerce orders")
    return branch




def _public_product_has_available_stock(
    product: Product | None,
    stock_map: dict[tuple[uuid.UUID, uuid.UUID | None], float],
) -> bool:
    """Return whether a product is sellable in the storefront warehouse.

    Products that do not track inventory (for example services) remain
    available. Tracked products need a positive available quantity in at
    least one product/variant inventory row; reserved quantities are already
    deducted by ``_get_storefront_stock_map``.
    """
    if not product or not product.track_inventory:
        return bool(product)
    return any(
        product_id == product.id and quantity > 0
        for (product_id, _variant_id), quantity in stock_map.items()
    )


async def _tracked_sale_items(db: AsyncSession, sale: Sale) -> list[tuple[SaleItem, Product]]:
    """Return tracked sale items without triggering async-incompatible lazy loads."""
    # A newly-created sale and eagerly-loaded sales already carry this
    # relationship in memory. Only query when SQLAlchemy left it unloaded.
    sale_items = sale.__dict__.get("items")
    if sale_items is None:
        result = await db.execute(
            select(SaleItem)
            .options(selectinload(SaleItem.product), selectinload(SaleItem.variant))
            .where(SaleItem.sale_id == sale.id)
        )
        sale_items = result.scalars().all()

    unresolved_product_ids = {
        item.product_id
        for item in sale_items
        if item.__dict__.get("product") is None
    }
    products: dict[uuid.UUID, Product] = {}
    if unresolved_product_ids:
        result = await db.execute(select(Product).where(Product.id.in_(unresolved_product_ids)))
        products = {product.id: product for product in result.scalars().all()}

    tracked_items: list[tuple[SaleItem, Product]] = []
    for item in sale_items:
        product = item.__dict__.get("product") or products.get(item.product_id)
        if product and product.track_inventory:
            tracked_items.append((item, product))
    return tracked_items


async def _reserve_storefront_sale(db: AsyncSession, sale: Sale) -> bool:
    """Confirm an ecommerce order and reserve its inventory exactly once."""
    # Payment providers can retry status callbacks long after operations has
    # started picking or dispatching the order.  Those retries must be safe:
    # inventory was already reserved at confirmation and the order remains a
    # valid order, not a stock failure.
    if sale.status in {
        SaleStatus.CONFIRMED,
        SaleStatus.PICKING,
        SaleStatus.PACKING,
        SaleStatus.DISPATCHED,
        SaleStatus.DELIVERED,
        SaleStatus.COMPLETED,
    }:
        return True
    if sale.status not in {SaleStatus.DRAFT, SaleStatus.QUOTE}:
        return False

    tracked_items = await _tracked_sale_items(db, sale)
    requested_by_product: dict[tuple[uuid.UUID, uuid.UUID | None], float] = {}
    for item, _product in tracked_items:
        key = (item.product_id, getattr(item, "variant_id", None))
        requested_by_product[key] = requested_by_product.get(key, 0.0) + item.quantity

    inventories: dict[tuple[uuid.UUID, uuid.UUID | None], Inventory] = {}
    for (product_id, variant_id), requested_quantity in requested_by_product.items():
        inventory = await lock_sale_inventory(
            db,
            company_id=sale.company_id,
            branch_id=sale.branch_id,
            warehouse_id=sale.warehouse_id,
            product_id=product_id,
            variant_id=variant_id,
        )
        available = (inventory.quantity - inventory.reserved_quantity) if inventory else 0
        if available < requested_quantity:
            return False
        inventories[(product_id, variant_id)] = inventory

    for item, _product in tracked_items:
        inventory = inventories[(item.product_id, getattr(item, "variant_id", None))]
        inventory.reserved_quantity += item.quantity
        db.add(InventoryMovement(
            product_id=item.product_id,
            variant_id=getattr(item, "variant_id", None),
            branch_id=sale.branch_id,
            warehouse_id=sale.warehouse_id,
            user_id=sale.user_id,
            type=MovementType.RESERVE,
            quantity=0.0,
            previous_stock=inventory.quantity,
            new_stock=inventory.quantity,
            unit_cost=inventory.average_cost,
            reference_id=str(sale.id),
            reason=f"Reserva ecommerce confirmada ({item.quantity:g} unidades)",
            company_id=sale.company_id,
        ))

    previous_status = sale.status
    sale.status = SaleStatus.CONFIRMED
    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(sale.company_id),
        event_type="SALE_STATUS_CHANGED",
        title="Orden confirmada",
        description="La orden fue confirmada y quedó lista para preparación.",
        status="success",
        metadata={"from": previous_status.value, "to": SaleStatus.CONFIRMED.value},
    )
    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(sale.company_id),
        event_type="INVENTORY_RESERVED",
        title="Inventario reservado",
        description="El inventario quedó reservado para esta orden.",
        status="success",
        metadata={"warehouse_id": str(sale.warehouse_id)},
    )
    enqueue_outbox_event(
        db,
        event_type="inventory.reserved",
        aggregate_type="sale",
        aggregate_id=sale.id,
        company_id=sale.company_id,
        payload={"sale_id": str(sale.id), "warehouse_id": str(sale.warehouse_id), "source": "storefront"},
    )
    return True


async def _cancel_storefront_sale_and_release_reservation(
    db: AsyncSession,
    sale: Sale,
) -> bool:
    """Cancel a checkout sale and release any reservation made at checkout."""
    previous_status = sale.status
    if sale.status in {SaleStatus.DRAFT, SaleStatus.QUOTE}:
        sale.status = SaleStatus.CANCELLED
        await log_sale_event(
            db,
            sale_id=str(sale.id),
            company_id=str(sale.company_id),
            event_type="SALE_STATUS_CHANGED",
            title="Orden cancelada",
            description="La orden fue cancelada por el estado del pago.",
            status="warning",
            metadata={"from": previous_status.value, "to": SaleStatus.CANCELLED.value},
        )
        return True
    if sale.status != SaleStatus.CONFIRMED:
        return False

    tracked_items = await _tracked_sale_items(db, sale)
    requested_by_product: dict[tuple[uuid.UUID, uuid.UUID | None], float] = {}
    for item, _product in tracked_items:
        key = (item.product_id, getattr(item, "variant_id", None))
        requested_by_product[key] = requested_by_product.get(key, 0.0) + item.quantity

    inventories: dict[tuple[uuid.UUID, uuid.UUID | None], Inventory] = {}
    for (product_id, variant_id), requested_quantity in requested_by_product.items():
        result = await db.execute(
            select(Inventory)
            .where(
                Inventory.product_id == product_id,
                Inventory.warehouse_id == sale.warehouse_id,
                Inventory.variant_id == variant_id if variant_id else Inventory.variant_id.is_(None),
            )
            .with_for_update()
        )
        inventory = result.scalars().first()
        if not inventory or inventory.reserved_quantity < requested_quantity:
            return False
        inventories[(product_id, variant_id)] = inventory

    for (product_id, variant_id), requested_quantity in requested_by_product.items():
        inventory = inventories[(product_id, variant_id)]
        inventory.reserved_quantity -= requested_quantity
        db.add(InventoryMovement(
            product_id=product_id,
            variant_id=variant_id,
            branch_id=sale.branch_id,
            warehouse_id=sale.warehouse_id,
            user_id=sale.user_id,
            type=MovementType.RELEASE,
            quantity=0.0,
            previous_stock=inventory.quantity,
            new_stock=inventory.quantity,
            unit_cost=inventory.average_cost,
            reference_id=str(sale.id),
            reason=f"Reserva ecommerce liberada ({requested_quantity:g} unidades)",
            company_id=sale.company_id,
        ))

    sale.status = SaleStatus.CANCELLED
    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(sale.company_id),
        event_type="SALE_STATUS_CHANGED",
        title="Orden cancelada",
        description="La orden fue cancelada por el estado del pago.",
        status="warning",
        metadata={"from": previous_status.value, "to": SaleStatus.CANCELLED.value},
    )
    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(sale.company_id),
        event_type="INVENTORY_RELEASED",
        title="Inventario liberado",
        description="La reserva de inventario fue liberada al cancelar la orden.",
        status="warning",
    )
    enqueue_outbox_event(
        db,
        event_type="inventory.released",
        aggregate_type="sale",
        aggregate_id=sale.id,
        company_id=sale.company_id,
        payload={"sale_id": str(sale.id), "warehouse_id": str(sale.warehouse_id), "source": "storefront"},
    )
    return True


@router.get("/", response_model=List[schemas.Storefront])
async def read_storefronts(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    result = await db.execute(
        select(Storefront).where(
            Storefront.company_id == current_user.company_id,
            Storefront.is_active == True,
        ).order_by(Storefront.created_at.asc())
    )
    return result.scalars().all()


@router.post("/", response_model=schemas.Storefront)
async def create_storefront(
    *,
    db: AsyncSession = Depends(get_db),
    storefront_in: schemas.StorefrontCreate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
    _plan: User = Depends(PlanLimitChecker(resource="storefronts", count_model=Storefront)),
) -> Any:
    # A company owns one public storefront.  Keeping the rule in the write
    # path lets existing tenants with historic duplicate rows keep working
    # while preventing any new split-store configuration.
    # Lock the company row first so two concurrent create requests cannot both
    # observe an empty storefront list and create duplicates.
    await db.execute(
        select(Company.id)
        .where(Company.id == current_user.company_id)
        .with_for_update()
    )
    existing_storefront = await db.scalar(
        select(Storefront.id).where(
            Storefront.company_id == current_user.company_id,
            Storefront.is_active == True,
        ).limit(1)
    )
    if existing_storefront:
        raise HTTPException(
            status_code=409,
            detail="La empresa ya tiene una tienda. Actualiza la tienda existente.",
        )

    if not storefront_in.name or not storefront_in.name.strip():
        raise HTTPException(status_code=422, detail="El nombre de la tienda es obligatorio.")

    await _validate_storefront_price_list(db, storefront_in.price_list_id, current_user.company_id)

    slug = await _available_storefront_slug(db, current_user.company_id, storefront_in.name)
    subdomain = await _available_storefront_subdomain(db, storefront_in.name)
    storefront_data = storefront_in.model_dump(exclude={"slug", "subdomain"})
    storefront = Storefront(
        **storefront_data,
        slug=slug,
        subdomain=subdomain,
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(storefront)
    try:
        await db.flush()
        initial_theme = build_home_document(storefront.theme_settings)
        db.add(StorefrontThemeDocumentModel(
            storefront_id=storefront.id,
            company_id=current_user.company_id,
            template_key="home",
            draft_document=initial_theme,
            published_document=initial_theme,
            draft_version=1,
            published_version=1,
            published_at=datetime.now(timezone.utc),
            published_by_id=current_user.id,
            created_by_id=current_user.id,
            updated_by_id=current_user.id,
        ))
        await ensure_default_shipping_configuration(db, storefront, current_user.id)
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=409,
            detail="No se pudo reservar la URL automática. Intenta guardar de nuevo.",
        ) from exc
    await db.refresh(storefront)
    return storefront


@router.put("/{storefront_id}", response_model=schemas.Storefront)
async def update_storefront(
    *,
    db: AsyncSession = Depends(get_db),
    storefront_id: uuid.UUID,
    storefront_in: schemas.StorefrontUpdate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    # Repair legacy rows created before automatic URLs were introduced without
    # changing URLs that are already in use.
    if not storefront.slug:
        storefront.slug = await _available_storefront_slug(db, current_user.company_id, storefront.name)
    if not storefront.subdomain:
        storefront.subdomain = await _available_storefront_subdomain(db, storefront.name)
    update_payload = storefront_in.model_dump(exclude_unset=True)
    if "price_list_id" in update_payload:
        await _validate_storefront_price_list(db, storefront_in.price_list_id, current_user.company_id)
    for field, value in update_payload.items():
        setattr(storefront, field, value)
    storefront.updated_by_id = current_user.id
    db.add(storefront)
    # Keep the old form/API compatible during rollout. A legacy home update was
    # historically published immediately, so mirror it into both theme states
    # while preserving the new section order and visibility settings.
    legacy_theme_settings = update_payload.get("theme_settings")
    if isinstance(legacy_theme_settings, dict) and isinstance(legacy_theme_settings.get("home"), dict):
        theme_document = await _get_theme_document(
            db,
            storefront,
            "home",
            create=True,
            user_id=current_user.id,
            lock=True,
        )
        current_document = theme_document.published_document if isinstance(theme_document.published_document, dict) else {}
        compatible_document = {
            **current_document,
            "template": "home",
            "legacy_home": legacy_theme_settings["home"],
        }
        try:
            normalized_theme = normalize_home_document(compatible_document, storefront.theme_settings)
            await _validate_theme_references(db, storefront, normalized_theme)
        except ValueError as exc:
            await db.rollback()
            raise HTTPException(status_code=422, detail=str(exc)) from exc
        next_published_version = theme_document.published_version + 1
        theme_document.draft_document = normalized_theme
        theme_document.published_document = normalized_theme
        theme_document.draft_version += 1
        theme_document.published_version = next_published_version
        theme_document.published_at = datetime.now(timezone.utc)
        theme_document.published_by_id = current_user.id
        theme_document.updated_by_id = current_user.id
        db.add(theme_document)
        db.add(StorefrontThemeRevisionModel(
            theme_document_id=theme_document.id,
            storefront_id=storefront.id,
            company_id=current_user.company_id,
            template_key="home",
            version=next_published_version,
            document=normalized_theme,
            operation="publish",
            created_by_id=current_user.id,
            updated_by_id=current_user.id,
        ))
        await log_activity(
            db,
            action="THEME_LEGACY_HOME_SYNCED",
            entity_type="StorefrontThemeDocument",
            entity_id=str(theme_document.id),
            user_id=current_user.id,
            company_id=current_user.company_id,
            details={"storefront_id": str(storefront.id), "template_key": "home", "published_version": next_published_version},
        )
    await db.commit()
    await db.refresh(storefront)
    return storefront


@router.get("/{storefront_id}/theme/components")
async def read_theme_component_registry(
    storefront_id: uuid.UUID,
    template_key: str = "home",
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> dict[str, Any]:
    """Return the safe component palette available to the current tenant."""
    await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    template_key = _theme_template_or_422(template_key)
    return {"template_key": template_key, "components": component_registry(template_key)}


@router.get("/{storefront_id}/media", response_model=List[schemas.StorefrontMediaAsset])
async def read_storefront_media(
    storefront_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> list[schemas.StorefrontMediaAsset]:
    """List only images owned by the current company's storefront."""
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    result = await db.execute(
        select(StorefrontMediaAsset).where(
            StorefrontMediaAsset.storefront_id == storefront.id,
            StorefrontMediaAsset.company_id == current_user.company_id,
            StorefrontMediaAsset.is_active == True,
        ).order_by(StorefrontMediaAsset.created_at.desc()).limit(MAX_STOREFRONT_MEDIA_ASSETS)
    )
    return [_serialize_storefront_media_asset(asset) for asset in result.scalars().all()]


@router.get("/{storefront_id}/media/{asset_id}")
async def read_storefront_media_asset(
    storefront_id: uuid.UUID,
    asset_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> FileResponse:
    """Serve one uploaded image through the authenticated tenant boundary."""
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    asset = await db.scalar(
        select(StorefrontMediaAsset).where(
            StorefrontMediaAsset.id == asset_id,
            StorefrontMediaAsset.storefront_id == storefront.id,
            StorefrontMediaAsset.company_id == current_user.company_id,
            StorefrontMediaAsset.is_active == True,
        )
    )
    if not asset:
        raise HTTPException(status_code=404, detail="Imagen no encontrada.")
    _, file_path = _resolve_public_asset_path(asset.storage_path)
    return FileResponse(
        file_path,
        media_type=asset.content_type,
        headers={"Cache-Control": "private, no-store"},
    )


@router.post("/{storefront_id}/media", response_model=schemas.StorefrontMediaAsset)
async def upload_storefront_media(
    storefront_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> schemas.StorefrontMediaAsset:
    """Upload a validated image and register it under one storefront tenant."""
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    current_count = await db.scalar(
        select(func.count(StorefrontMediaAsset.id)).where(
            StorefrontMediaAsset.storefront_id == storefront.id,
            StorefrontMediaAsset.company_id == current_user.company_id,
            StorefrontMediaAsset.is_active == True,
        )
    )
    if int(current_count or 0) >= MAX_STOREFRONT_MEDIA_ASSETS:
        raise HTTPException(
            status_code=409,
            detail=f"Esta tienda alcanzó el límite de {MAX_STOREFRONT_MEDIA_ASSETS} imágenes.",
        )

    stored = await save_image_upload(file)
    asset = StorefrontMediaAsset(
        storefront_id=storefront.id,
        company_id=current_user.company_id,
        storage_path=str(stored["storage_path"]),
        original_filename=_safe_media_filename(
            str(stored.get("file_name") or ""),
            str(stored["storage_path"]).rsplit("/", 1)[-1],
        ),
        content_type=str(stored["content_type"]),
        size_bytes=int(stored["size_bytes"]),
        width=int(stored["width"]),
        height=int(stored["height"]),
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(asset)
    try:
        await log_activity(
            db,
            action="STOREFRONT_MEDIA_UPLOADED",
            entity_type="StorefrontMediaAsset",
            entity_id=str(asset.id),
            user_id=current_user.id,
            company_id=current_user.company_id,
            details={
                "storefront_id": str(storefront.id),
                "content_type": asset.content_type,
                "size_bytes": asset.size_bytes,
            },
        )
        await db.commit()
    except Exception as exc:
        await db.rollback()
        logger.exception(
            "Failed to register storefront media asset",
            extra={
                "storefront_id": str(storefront.id),
                "company_id": str(current_user.company_id),
            },
        )
        try:
            Path(str(stored["file_path"])).unlink(missing_ok=True)
        except OSError:
            pass
        raise HTTPException(status_code=500, detail="No fue posible registrar la imagen.") from exc
    await db.refresh(asset)
    return _serialize_storefront_media_asset(asset)


@router.post(
    "/{storefront_id}/theme/{template_key}/preview-session",
    response_model=schemas.StorefrontThemePreviewSession,
)
async def create_theme_preview_session(
    storefront_id: uuid.UUID,
    template_key: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> schemas.StorefrontThemePreviewSession:
    template_key = _theme_template_or_422(template_key)
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    preview_url = _storefront_preview_url(storefront)
    if not preview_url:
        raise HTTPException(
            status_code=422,
            detail="La tienda no tiene un subdominio de plataforma válido para previsualizar.",
        )
    token, expires_at = _create_storefront_theme_preview_session(storefront, current_user.id, template_key)
    return schemas.StorefrontThemePreviewSession(
        token=token,
        expires_at=expires_at,
        preview_url=f"{preview_url}?lumefy_preview=1&preview_token={quote(token, safe='')}",
        template_key=template_key,
    )


@router.get("/{storefront_id}/theme/{template_key}", response_model=schemas.StorefrontThemeDocument)
async def read_theme_document(
    storefront_id: uuid.UUID,
    template_key: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> schemas.StorefrontThemeDocument:
    template_key = _theme_template_or_422(template_key)
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    document = await _get_theme_document(
        db,
        storefront,
        template_key,
        create=True,
        user_id=current_user.id,
    )
    await db.commit()
    await db.refresh(document)
    return _serialize_theme_document(document, storefront.theme_settings, storefront)


@router.put("/{storefront_id}/theme/{template_key}/draft", response_model=schemas.StorefrontThemeDocument)
async def save_theme_draft(
    storefront_id: uuid.UUID,
    template_key: str,
    draft_in: schemas.StorefrontThemeDraftUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> schemas.StorefrontThemeDocument:
    template_key = _theme_template_or_422(template_key)
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    document = await _get_theme_document(
        db,
        storefront,
        template_key,
        create=True,
        user_id=current_user.id,
        lock=True,
    )
    if draft_in.expected_draft_version != document.draft_version:
        raise HTTPException(
            status_code=409,
            detail="El borrador cambió mientras lo editabas. Recarga la tienda antes de guardar.",
        )
    try:
        normalized = _normalize_theme_document(template_key, draft_in.document, storefront.theme_settings)
        await _validate_theme_references(db, storefront, normalized)
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    document.draft_document = normalized
    document.draft_version += 1
    document.updated_by_id = current_user.id
    db.add(document)
    await log_activity(
        db,
        action="THEME_DRAFT_SAVED",
        entity_type="StorefrontThemeDocument",
        entity_id=str(document.id),
        user_id=current_user.id,
        company_id=current_user.company_id,
        details={"storefront_id": str(storefront.id), "template_key": template_key, "draft_version": document.draft_version},
    )
    await db.commit()
    await db.refresh(document)
    return _serialize_theme_document(document, storefront.theme_settings, storefront)


@router.post("/{storefront_id}/theme/{template_key}/publish", response_model=schemas.StorefrontThemeDocument)
async def publish_theme_document(
    storefront_id: uuid.UUID,
    template_key: str,
    publish_in: schemas.StorefrontThemePublishRequest | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> schemas.StorefrontThemeDocument:
    template_key = _theme_template_or_422(template_key)
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    document = await _get_theme_document(
        db,
        storefront,
        template_key,
        create=True,
        user_id=current_user.id,
        lock=True,
    )
    expected_version = publish_in.expected_draft_version if publish_in else None
    if expected_version is not None and expected_version != document.draft_version:
        raise HTTPException(
            status_code=409,
            detail="El borrador cambió mientras lo editabas. Recarga la tienda antes de publicar.",
        )
    try:
        published = _normalize_theme_document(template_key, document.draft_document, storefront.theme_settings)
        await _validate_theme_references(db, storefront, published)
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    next_version = document.published_version + 1
    document.published_document = published
    document.published_version = next_version
    document.published_at = datetime.now(timezone.utc)
    document.published_by_id = current_user.id
    document.updated_by_id = current_user.id
    db.add(document)
    db.add(StorefrontThemeRevisionModel(
        theme_document_id=document.id,
        storefront_id=storefront.id,
        company_id=current_user.company_id,
        template_key=template_key,
        version=next_version,
        document=published,
        operation="publish",
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    ))
    await log_activity(
        db,
        action="THEME_PUBLISHED",
        entity_type="StorefrontThemeDocument",
        entity_id=str(document.id),
        user_id=current_user.id,
        company_id=current_user.company_id,
        details={"storefront_id": str(storefront.id), "template_key": template_key, "published_version": next_version},
    )
    await db.commit()
    await db.refresh(document)
    return _serialize_theme_document(document, storefront.theme_settings, storefront)


@router.get("/{storefront_id}/theme/{template_key}/revisions", response_model=List[schemas.StorefrontThemeRevision])
async def read_theme_revisions(
    storefront_id: uuid.UUID,
    template_key: str,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> list[schemas.StorefrontThemeRevision]:
    template_key = _theme_template_or_422(template_key)
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    result = await db.execute(
        select(StorefrontThemeRevisionModel).where(
            StorefrontThemeRevisionModel.storefront_id == storefront.id,
            StorefrontThemeRevisionModel.company_id == current_user.company_id,
            StorefrontThemeRevisionModel.template_key == template_key,
            StorefrontThemeRevisionModel.is_active == True,
        ).order_by(StorefrontThemeRevisionModel.version.desc()).limit(50)
    )
    return [
        schemas.StorefrontThemeRevision.model_validate(item, from_attributes=True)
        for item in result.scalars().all()
    ]


@router.post("/{storefront_id}/theme/{template_key}/restore/{revision_id}", response_model=schemas.StorefrontThemeDocument)
async def restore_theme_revision(
    storefront_id: uuid.UUID,
    template_key: str,
    revision_id: uuid.UUID,
    restore_in: schemas.StorefrontThemeRestoreRequest | None = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> schemas.StorefrontThemeDocument:
    template_key = _theme_template_or_422(template_key)
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    document = await _get_theme_document(
        db,
        storefront,
        template_key,
        create=True,
        user_id=current_user.id,
        lock=True,
    )
    expected_version = restore_in.expected_draft_version if restore_in else None
    if expected_version is not None and expected_version != document.draft_version:
        raise HTTPException(
            status_code=409,
            detail="El borrador cambió mientras lo editabas. Recarga la tienda antes de restaurar.",
        )
    revision = await db.scalar(
        select(StorefrontThemeRevisionModel).where(
            StorefrontThemeRevisionModel.id == revision_id,
            StorefrontThemeRevisionModel.theme_document_id == document.id,
            StorefrontThemeRevisionModel.storefront_id == storefront.id,
            StorefrontThemeRevisionModel.company_id == current_user.company_id,
            StorefrontThemeRevisionModel.template_key == template_key,
            StorefrontThemeRevisionModel.is_active == True,
        )
    )
    if not revision:
        raise HTTPException(status_code=404, detail="La revisión no existe en esta tienda")
    try:
        restored = _normalize_theme_document(template_key, revision.document, storefront.theme_settings)
        await _validate_theme_references(db, storefront, restored)
    except ValueError as exc:
        await db.rollback()
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    document.draft_document = restored
    document.draft_version += 1
    document.updated_by_id = current_user.id
    db.add(document)
    await log_activity(
        db,
        action="THEME_REVISION_RESTORED",
        entity_type="StorefrontThemeDocument",
        entity_id=str(document.id),
        user_id=current_user.id,
        company_id=current_user.company_id,
        details={
            "storefront_id": str(storefront.id),
            "template_key": template_key,
            "revision_id": str(revision.id),
            "draft_version": document.draft_version,
        },
    )
    await db.commit()
    await db.refresh(document)
    return _serialize_theme_document(document, storefront.theme_settings, storefront)


@router.get("/{storefront_id}/readiness")
async def read_storefront_readiness(
    storefront_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    """Return the operational prerequisites that must be met before selling online."""
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    products_result = await db.execute(
        select(PublishedProduct)
        .options(selectinload(PublishedProduct.product))
        .where(
            PublishedProduct.storefront_id == storefront.id,
            PublishedProduct.is_active == True,
            PublishedProduct.is_published == True,
        )
    )
    published_products = products_result.scalars().all()
    fulfillment_warehouse: Warehouse | None = None
    fulfillment_issue: str | None = None
    try:
        fulfillment_warehouse = await _resolve_storefront_fulfillment_warehouse(db, storefront)
    except HTTPException as exc:
        fulfillment_issue = str(exc.detail)

    # Avoid turning a missing warehouse into a misleading "out of stock"
    # result. Readiness reports the actual configuration problem separately.
    stock_map = (
        await _get_storefront_stock_map(
            db,
            storefront,
            [item.product_id for item in published_products],
            warehouse=fulfillment_warehouse,
        )
        if fulfillment_warehouse and published_products
        else {}
    )
    out_of_stock_count = sum(
        1
        for item in published_products
        if fulfillment_warehouse and item.product and item.product.track_inventory and sum(
            value for (product_id, _variant_id), value in stock_map.items() if product_id == item.product_id
        ) <= 0
    )
    gateways_result = await db.execute(
        select(StorePaymentGateway).where(
            StorePaymentGateway.storefront_id == storefront.id,
            StorePaymentGateway.is_active == True,
            StorePaymentGateway.is_enabled == True,
            StorePaymentGateway.provider.in_(SUPPORTED_PUBLIC_PAYMENT_PROVIDERS),
        )
    )
    configured_gateways = gateways_result.scalars().all()
    enabled_gateway_modes: list[bool] = []
    gateway_configuration_issues: list[str] = []
    for gateway in configured_gateways:
        try:
            _validate_gateway_checkout_configuration(gateway)
        except HTTPException:
            # Keep readiness actionable without returning provider secrets or
            # raw configuration values to the client.
            gateway_configuration_issues.append(
                f"Completa la configuración de {gateway.display_name} antes de habilitarla para vender."
            )
            continue
        enabled_gateway_modes.append(gateway.is_sandbox)
    payment_readiness = summarize_payment_readiness(enabled_gateway_modes)
    sandbox_gateways = int(payment_readiness["sandbox_payment_gateways"])
    production_gateways = int(payment_readiness["production_payment_gateways"])

    primary_domain_result = await db.execute(
        select(StorefrontDomain.domain, StorefrontDomain.is_verified)
        .where(
            StorefrontDomain.storefront_id == storefront.id,
            StorefrontDomain.is_active == True,
            StorefrontDomain.is_primary == True,
        )
        .order_by(StorefrontDomain.created_at.asc())
        .limit(1)
    )
    primary_domain = primary_domain_result.first()
    primary_custom_domain_status = (
        "not_configured"
        if not primary_domain
        else "verified" if primary_domain.is_verified else "pending_verification"
    )
    primary_domain_issue = (
        "Verifica el dominio personalizado principal para habilitar la venta en producción."
        if primary_custom_domain_status == "pending_verification"
        else None
    )

    issues: list[str] = []
    if not storefront.is_enabled:
        issues.append("La tienda está en borrador.")
    if not published_products:
        issues.append("Publica al menos un producto.")
    if out_of_stock_count:
        issues.append(f"{out_of_stock_count} producto(s) publicado(s) no tienen stock.")
    if payment_readiness["payment_issue"]:
        issues.append(str(payment_readiness["payment_issue"]))
    issues.extend(gateway_configuration_issues)
    if fulfillment_issue:
        issues.append(fulfillment_issue)
    if primary_domain_issue:
        issues.append(primary_domain_issue)

    return {
        "ready": not issues,
        # A pending custom primary domain blocks production readiness, while
        # the platform subdomain remains usable for a sandbox walkthrough.
        "sandbox_ready": (
            sandbox_gateways > 0
            and storefront.is_enabled
            and bool(published_products)
            and out_of_stock_count == 0
            and fulfillment_issue is None
        ),
        "published_products": len(published_products),
        "out_of_stock_products": out_of_stock_count,
        "enabled_payment_gateways": int(payment_readiness["enabled_payment_gateways"]),
        "sandbox_payment_gateways": sandbox_gateways,
        "production_payment_gateways": production_gateways,
        "primary_custom_domain": primary_domain.domain if primary_domain else None,
        "primary_custom_domain_status": primary_custom_domain_status,
        "issues": issues,
    }


@router.get("/domains", response_model=List[schemas.StorefrontDomain])
async def read_storefront_domains(
    db: AsyncSession = Depends(get_db),
    storefront_id: uuid.UUID | None = None,
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    query = select(StorefrontDomain).where(
        StorefrontDomain.company_id == current_user.company_id,
        StorefrontDomain.is_active == True,
    )
    if storefront_id:
        query = query.where(StorefrontDomain.storefront_id == storefront_id)
    result = await db.execute(query)
    domains = result.scalars().all()
    verification_token_created = False
    for domain in domains:
        # `any()` cannot consume asynchronous calls.  Every legacy domain must
        # also receive a token, not just the first one that needs it.
        if await _ensure_domain_verification_token(domain):
            verification_token_created = True
    if verification_token_created:
        await db.commit()
    return [_serialize_domain(domain) for domain in domains]


@router.post("/domains", response_model=schemas.StorefrontDomain)
async def create_storefront_domain(
    *,
    db: AsyncSession = Depends(get_db),
    domain_in: schemas.StorefrontDomainCreate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    await _get_storefront_or_404(db, domain_in.storefront_id, current_user.company_id)
    normalized_domain = _normalize_custom_domain(domain_in.domain)
    platform_domain, _ = _platform_storefront_host_and_port()
    if platform_domain and (normalized_domain == platform_domain or normalized_domain.endswith(f".{platform_domain}")):
        raise HTTPException(status_code=422, detail="Ese dominio pertenece a la plataforma. Usa el subdominio de la tienda.")
    existing_domain = await db.scalar(
        select(StorefrontDomain)
        .where(StorefrontDomain.domain == normalized_domain)
        .with_for_update()
    )
    if existing_domain and existing_domain.is_active:
        raise HTTPException(status_code=409, detail="Ese dominio ya está registrado.")
    if domain_in.is_primary:
        await db.execute(
            select(StorefrontDomain).where(
                StorefrontDomain.storefront_id == domain_in.storefront_id,
                StorefrontDomain.company_id == current_user.company_id,
                StorefrontDomain.is_active == True,
            ).with_for_update()
        )
        await db.execute(
            StorefrontDomain.__table__.update()
            .where(StorefrontDomain.storefront_id == domain_in.storefront_id, StorefrontDomain.is_active == True)
            .values(is_primary=False)
        )
    if existing_domain:
        # A delete is intentionally soft so the historical record and any
        # NPM identifiers remain available for cleanup. Reuse that row when a
        # merchant registers the same domain again instead of violating the
        # global unique constraint on `domain`.
        domain = existing_domain
        domain.storefront_id = domain_in.storefront_id
        domain.is_primary = domain_in.is_primary
        domain.is_active = True
        domain.is_verified = False
        domain.verification_token = secrets.token_urlsafe(24)
        domain.verified_at = None
        domain.provisioning_status = "PENDING_VERIFICATION"
        domain.provisioning_attempts = 0
        domain.provisioning_error = None
        domain.provisioning_next_attempt_at = None
        domain.provisioning_last_attempt_at = None
        domain.provisioned_at = None
        domain.company_id = current_user.company_id
        domain.updated_by_id = current_user.id
    else:
        domain = StorefrontDomain(
            domain=normalized_domain,
            storefront_id=domain_in.storefront_id,
            is_primary=domain_in.is_primary,
            is_verified=False,
            verification_token=secrets.token_urlsafe(24),
            provisioning_status="PENDING_VERIFICATION",
            company_id=current_user.company_id,
            created_by_id=current_user.id,
            updated_by_id=current_user.id,
        )
    db.add(domain)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Ese dominio ya está registrado.") from exc
    await db.refresh(domain)
    return _serialize_domain(domain)


@router.put("/domains/{domain_id}", response_model=schemas.StorefrontDomain)
async def update_storefront_domain(
    *,
    db: AsyncSession = Depends(get_db),
    domain_id: uuid.UUID,
    domain_in: schemas.StorefrontDomainUpdate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    result = await db.execute(
        select(StorefrontDomain).where(
            StorefrontDomain.id == domain_id,
            StorefrontDomain.company_id == current_user.company_id,
            StorefrontDomain.is_active == True,
        )
    )
    domain = result.scalars().first()
    if not domain:
        raise HTTPException(status_code=404, detail="Storefront domain not found")
    if domain_in.is_primary:
        await db.execute(
            StorefrontDomain.__table__.update()
            .where(
                StorefrontDomain.storefront_id == domain.storefront_id,
                StorefrontDomain.id != domain.id,
                StorefrontDomain.is_active == True,
            )
            .values(is_primary=False)
        )
    for field, value in domain_in.model_dump(exclude_unset=True).items():
        setattr(domain, field, value)
    domain.updated_by_id = current_user.id
    db.add(domain)
    await db.commit()
    await db.refresh(domain)
    return _serialize_domain(domain)


@router.post("/domains/{domain_id}/verify", response_model=schemas.StorefrontDomain)
async def verify_storefront_domain(
    *,
    db: AsyncSession = Depends(get_db),
    domain_id: uuid.UUID,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    domain = await db.scalar(
        select(StorefrontDomain).where(
            StorefrontDomain.id == domain_id,
            StorefrontDomain.company_id == current_user.company_id,
            StorefrontDomain.is_active == True,
        )
    )
    if not domain:
        raise HTTPException(status_code=404, detail="Storefront domain not found")
    await _ensure_domain_verification_token(domain)
    if not await _verify_domain_txt_record(domain):
        db.add(domain)
        await db.commit()
        raise HTTPException(
            status_code=409,
            detail=f"No encontramos el TXT {_domain_verification_record(domain.domain)}. Publícalo y espera la propagación DNS.",
        )
    domain.is_verified = True
    domain.verified_at = datetime.now(timezone.utc)
    domain.provisioning_status = "QUEUED" if settings.NPM_PROVISIONING_ENABLED else "NOT_CONFIGURED"
    domain.provisioning_attempts = 0
    domain.provisioning_error = None
    domain.provisioning_next_attempt_at = datetime.now(timezone.utc) if settings.NPM_PROVISIONING_ENABLED else None
    domain.provisioning_last_attempt_at = None
    domain.updated_by_id = current_user.id
    db.add(domain)
    await db.commit()
    await db.refresh(domain)
    return _serialize_domain(domain)


@router.post("/domains/{domain_id}/provision", response_model=schemas.StorefrontDomain)
async def retry_storefront_domain_provisioning(
    *,
    db: AsyncSession = Depends(get_db),
    domain_id: uuid.UUID,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    domain = await db.scalar(
        select(StorefrontDomain).where(
            StorefrontDomain.id == domain_id,
            StorefrontDomain.company_id == current_user.company_id,
            StorefrontDomain.is_active == True,
        )
    )
    if not domain:
        raise HTTPException(status_code=404, detail="Storefront domain not found")
    if not domain.is_verified:
        raise HTTPException(status_code=409, detail="Primero verifica el registro TXT del dominio.")
    if not settings.NPM_PROVISIONING_ENABLED:
        raise HTTPException(status_code=503, detail="El aprovisionamiento automático de dominios no está configurado.")
    domain.provisioning_status = "QUEUED"
    domain.provisioning_attempts = 0
    domain.provisioning_error = None
    domain.provisioning_next_attempt_at = datetime.now(timezone.utc)
    domain.provisioning_last_attempt_at = None
    domain.updated_by_id = current_user.id
    db.add(domain)
    await db.commit()
    await db.refresh(domain)
    return _serialize_domain(domain)


@router.delete("/domains/{domain_id}")
async def delete_storefront_domain(
    *,
    db: AsyncSession = Depends(get_db),
    domain_id: uuid.UUID,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    result = await db.execute(
        select(StorefrontDomain).where(
            StorefrontDomain.id == domain_id,
            StorefrontDomain.company_id == current_user.company_id,
            StorefrontDomain.is_active == True,
        )
    )
    domain = result.scalars().first()
    if not domain:
        raise HTTPException(status_code=404, detail="Storefront domain not found")
    domain.is_active = False
    should_deprovision = settings.NPM_PROVISIONING_ENABLED and (
        domain.is_verified or domain.npm_proxy_host_id is not None
    )
    domain.provisioning_status = "REMOVAL_QUEUED" if should_deprovision else "REMOVED"
    domain.provisioning_attempts = 0
    domain.provisioning_error = None
    domain.provisioning_next_attempt_at = datetime.now(timezone.utc) if should_deprovision else None
    domain.provisioning_last_attempt_at = None
    domain.updated_by_id = current_user.id
    db.add(domain)
    await db.commit()
    return {"ok": True}


@router.get("/collections", response_model=List[schemas.StoreCollection])
async def read_collections(
    db: AsyncSession = Depends(get_db),
    storefront_id: uuid.UUID | None = None,
    search: str | None = None,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int | None, Query(ge=1, le=101)] = None,
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    query = select(StoreCollection).where(
        StoreCollection.company_id == current_user.company_id,
        StoreCollection.is_active == True,
    )
    if storefront_id:
        query = query.where(StoreCollection.storefront_id == storefront_id)
    if search and search.strip():
        query = query.where(or_(StoreCollection.name.icontains(search.strip(), autoescape=True),
                                StoreCollection.slug.icontains(search.strip(), autoescape=True)))
    query = query.order_by(StoreCollection.sort_order.asc(), StoreCollection.name.asc(), StoreCollection.id.asc()).offset(skip)
    if limit is not None:
        query = query.limit(limit)
    result = await db.execute(query)
    return result.scalars().all()


@router.post("/collections", response_model=schemas.StoreCollection)
async def create_collection(
    *,
    db: AsyncSession = Depends(get_db),
    collection_in: schemas.StoreCollectionCreate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    await _get_storefront_or_404(db, collection_in.storefront_id, current_user.company_id)
    collection = StoreCollection(
        **collection_in.model_dump(),
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(collection)
    await db.commit()
    await db.refresh(collection)
    return collection


@router.put("/collections/{collection_id}", response_model=schemas.StoreCollection)
async def update_collection(
    *,
    db: AsyncSession = Depends(get_db),
    collection_id: uuid.UUID,
    collection_in: schemas.StoreCollectionUpdate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    collection = await _get_collection_or_404(db, collection_id, current_user.company_id)
    for field, value in collection_in.model_dump(exclude_unset=True).items():
        setattr(collection, field, value)
    collection.updated_by_id = current_user.id
    db.add(collection)
    await db.commit()
    await db.refresh(collection)
    return collection


@router.get("/collections/{collection_id}/rules", response_model=List[schemas.StoreCollectionRule])
async def read_collection_rules(
    collection_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    await _get_collection_or_404(db, collection_id, current_user.company_id)
    result = await db.execute(
        select(StoreCollectionRule)
        .where(
            StoreCollectionRule.collection_id == collection_id,
            StoreCollectionRule.company_id == current_user.company_id,
            StoreCollectionRule.is_active == True,
        )
        .order_by(StoreCollectionRule.position.asc())
    )
    return result.scalars().all()


def _validate_collection_rule(rule: schemas.StoreCollectionRuleCreate) -> None:
    try:
        validate_collection_rule(rule)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


@router.post("/collections/rules/preview", response_model=schemas.StoreCollectionRulesPreviewResponse)
async def preview_collection_rule_draft(
    preview_in: schemas.StoreCollectionRulesPreviewRequest,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    await _get_storefront_or_404(db, preview_in.storefront_id, current_user.company_id)
    for rule in preview_in.rules:
        _validate_collection_rule(rule)

    excluded_product_ids: set[uuid.UUID] = set()
    if preview_in.collection_id:
        collection = await _get_collection_or_404(db, preview_in.collection_id, current_user.company_id)
        if collection.storefront_id != preview_in.storefront_id:
            raise HTTPException(status_code=400, detail="La colección no pertenece a la tienda seleccionada.")
        excluded_result = await db.execute(
            select(StoreCollectionProduct.published_product_id).where(
                StoreCollectionProduct.collection_id == collection.id,
                StoreCollectionProduct.company_id == current_user.company_id,
                StoreCollectionProduct.is_excluded == True,
            )
        )
        excluded_product_ids = set(excluded_result.scalars().all())

    matches = await preview_collection_rules(
        db,
        storefront_id=preview_in.storefront_id,
        company_id=current_user.company_id,
        rules=preview_in.rules,
        rule_match=preview_in.rule_match,
    )
    included = [product for product in matches if product.id not in excluded_product_ids]
    excluded_count = len(matches) - len(included)
    return schemas.StoreCollectionRulesPreviewResponse(
        matched_count=len(matches),
        included_count=len(included),
        excluded_count=excluded_count,
        products=[
            schemas.StoreCollectionRulesPreviewProduct(
                id=product.id,
                title=(product.custom_title or (product.product.name if product.product else "") or "").strip(),
                slug=product.slug,
            )
            for product in included[:8]
        ],
    )


@router.put("/collections/{collection_id}/rules", response_model=schemas.StoreCollectionRulesApplyResponse)
async def replace_collection_rules(
    collection_id: uuid.UUID,
    rules_in: schemas.StoreCollectionRulesUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    collection = await _get_collection_or_404(db, collection_id, current_user.company_id)
    for rule in rules_in.rules:
        _validate_collection_rule(rule)

    collection.collection_mode = rules_in.collection_mode
    collection.rule_match = rules_in.rule_match
    collection.updated_by_id = current_user.id
    await db.execute(
        delete(StoreCollectionRule).where(
            StoreCollectionRule.collection_id == collection_id,
            StoreCollectionRule.company_id == current_user.company_id,
        )
    )
    for position, rule in enumerate(rules_in.rules):
        db.add(
            StoreCollectionRule(
                collection_id=collection_id,
                field=rule.field,
                operator=rule.operator,
                value=rule.value.strip(),
                position=position,
                company_id=current_user.company_id,
                created_by_id=current_user.id,
                updated_by_id=current_user.id,
            )
        )

    await db.flush()
    # The collection was loaded before the bulk rule replacement. Refresh its
    # relationship explicitly so the reconciliation evaluates the rules that
    # were just persisted, not a relationship snapshot left in the session.
    await db.refresh(collection, attribute_names=["rules"])
    stats = {"matched_count": 0, "added_count": 0, "removed_count": 0, "excluded_count": 0}
    if collection.collection_mode == "automated":
        stats = await reconcile_automated_collections(
            db,
            storefront_id=collection.storefront_id,
            company_id=current_user.company_id,
            user_id=current_user.id,
            collection_id=collection.id,
        )
    else:
        excluded_links = await db.scalars(
            select(StoreCollectionProduct).where(
                StoreCollectionProduct.collection_id == collection.id,
                StoreCollectionProduct.company_id == current_user.company_id,
                StoreCollectionProduct.is_excluded == True,
            )
        )
        for link in excluded_links.all():
            link.is_excluded = False
            link.updated_by_id = current_user.id
    await db.commit()
    return stats


@router.post("/collections/{collection_id}/rules/apply", response_model=schemas.StoreCollectionRulesApplyResponse)
async def apply_collection_rules(
    collection_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    collection = await _get_collection_or_404(db, collection_id, current_user.company_id)
    if collection.collection_mode != "automated":
        raise HTTPException(status_code=422, detail="Cambia la colección a Automática para aplicar reglas.")
    await db.refresh(collection, attribute_names=["rules"])
    stats = await reconcile_automated_collections(
        db,
        storefront_id=collection.storefront_id,
        company_id=current_user.company_id,
        user_id=current_user.id,
        collection_id=collection.id,
    )
    await db.commit()
    return stats


@router.post("/collections/{collection_id}/products", response_model=schemas.StoreCollectionProduct)
async def add_product_to_collection(
    *,
    db: AsyncSession = Depends(get_db),
    collection_id: uuid.UUID,
    link_in: schemas.StoreCollectionProductCreate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    collection = await _get_collection_or_404(db, collection_id, current_user.company_id)
    if collection.collection_mode == "automated":
        raise HTTPException(status_code=422, detail="Las colecciones automáticas se administran mediante reglas.")
    published_product = await _get_published_product_or_404(db, link_in.published_product_id, current_user.company_id)
    if published_product.storefront_id != collection.storefront_id:
        raise HTTPException(status_code=400, detail="Collection and published product must belong to the same storefront")

    result = await db.execute(
        select(StoreCollectionProduct).where(
            StoreCollectionProduct.collection_id == collection_id,
            StoreCollectionProduct.published_product_id == link_in.published_product_id,
        )
    )
    existing_link = result.scalars().first()
    if existing_link:
        existing_link.is_active = True
        existing_link.is_excluded = False
        existing_link.sort_order = link_in.sort_order
        existing_link.updated_by_id = current_user.id
        db.add(existing_link)
        await db.commit()
        await db.refresh(existing_link)
        return existing_link

    link = StoreCollectionProduct(
        collection_id=collection_id,
        published_product_id=link_in.published_product_id,
        sort_order=link_in.sort_order,
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(link)
    await db.commit()
    await db.refresh(link)
    return link


@router.get("/collections/{collection_id}/products", response_model=List[schemas.StoreCollectionProduct])
async def read_collection_products(
    collection_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    await _get_collection_or_404(db, collection_id, current_user.company_id)
    result = await db.execute(
        select(StoreCollectionProduct).where(
            StoreCollectionProduct.collection_id == collection_id,
            StoreCollectionProduct.company_id == current_user.company_id,
            or_(
                StoreCollectionProduct.is_active == True,
                StoreCollectionProduct.is_excluded == True,
            ),
        ).order_by(StoreCollectionProduct.sort_order.asc(), StoreCollectionProduct.created_at.asc())
    )
    return result.scalars().all()


@router.delete("/collections/{collection_id}/products/{published_product_id}")
async def remove_product_from_collection(
    collection_id: uuid.UUID,
    published_product_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    collection = await _get_collection_or_404(db, collection_id, current_user.company_id)
    result = await db.execute(
        select(StoreCollectionProduct).where(
            StoreCollectionProduct.collection_id == collection_id,
            StoreCollectionProduct.published_product_id == published_product_id,
            StoreCollectionProduct.company_id == current_user.company_id,
        )
    )
    link = result.scalars().first()
    if not link or (collection.collection_mode != "automated" and not link.is_active):
        raise HTTPException(status_code=404, detail="Collection product link not found")
    link.is_active = False
    link.is_excluded = collection.collection_mode == "automated"
    link.updated_by_id = current_user.id
    db.add(link)
    await db.commit()
    return {"ok": True, "excluded": link.is_excluded}


@router.post(
    "/collections/{collection_id}/products/{published_product_id}/restore",
    response_model=schemas.StoreCollectionProduct,
)
async def restore_automated_collection_product(
    collection_id: uuid.UUID,
    published_product_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    collection = await _get_collection_or_404(db, collection_id, current_user.company_id)
    if collection.collection_mode != "automated":
        raise HTTPException(status_code=422, detail="Esta acción solo aplica a colecciones automáticas.")
    link = await db.scalar(
        select(StoreCollectionProduct).where(
            StoreCollectionProduct.collection_id == collection.id,
            StoreCollectionProduct.published_product_id == published_product_id,
            StoreCollectionProduct.company_id == current_user.company_id,
            StoreCollectionProduct.is_excluded == True,
        )
    )
    if not link:
        raise HTTPException(status_code=404, detail="El producto no está excluido de esta colección.")
    link.is_excluded = False
    link.updated_by_id = current_user.id
    await db.flush()
    await reconcile_automated_collections(
        db,
        storefront_id=collection.storefront_id,
        company_id=current_user.company_id,
        user_id=current_user.id,
        product_ids=[published_product_id],
        collection_id=collection.id,
    )
    await db.commit()
    await db.refresh(link)
    return link


@router.get("/published-products", response_model=List[schemas.PublishedProduct])
async def read_published_products(
    db: AsyncSession = Depends(get_db),
    storefront_id: uuid.UUID | None = None,
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    query = (
        select(PublishedProduct)
        .options(selectinload(PublishedProduct.product))
        .where(
        PublishedProduct.company_id == current_user.company_id,
        PublishedProduct.is_active == True,
        )
    )
    if storefront_id:
        query = query.where(PublishedProduct.storefront_id == storefront_id)
    query = query.order_by(PublishedProduct.sort_order.asc(), PublishedProduct.created_at.desc())
    result = await db.execute(query)
    return [_serialize_admin_published_product(item) for item in result.scalars().all()]


@router.post("/published-products", response_model=schemas.PublishedProduct)
async def create_published_product(
    *,
    db: AsyncSession = Depends(get_db),
    published_product_in: schemas.PublishedProductCreate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    await _get_storefront_or_404(db, published_product_in.storefront_id, current_user.company_id)
    product_result = await db.execute(
        select(Product).where(
            Product.id == published_product_in.product_id,
            Product.company_id == current_user.company_id,
            Product.is_active == True,
        )
    )
    product = product_result.scalars().first()
    if not product:
        raise HTTPException(status_code=404, detail="Product not found")

    published_product = PublishedProduct(
        **published_product_in.model_dump(),
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(published_product)
    await db.flush()
    await reconcile_products_collections(
        db,
        company_id=current_user.company_id,
        product_ids=[published_product.product_id],
        user_id=current_user.id,
    )
    await db.commit()
    await db.refresh(published_product, attribute_names=["product"])
    return _serialize_admin_published_product(published_product)


@router.put("/published-products/{published_product_id}", response_model=schemas.PublishedProduct)
async def update_published_product(
    *,
    db: AsyncSession = Depends(get_db),
    published_product_id: uuid.UUID,
    published_product_in: schemas.PublishedProductUpdate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    published_product = await _get_published_product_or_404(db, published_product_id, current_user.company_id)
    for field, value in published_product_in.model_dump(exclude_unset=True).items():
        setattr(published_product, field, value)
    published_product.updated_by_id = current_user.id
    db.add(published_product)
    await db.flush()
    await reconcile_products_collections(
        db,
        company_id=current_user.company_id,
        product_ids=[published_product.product_id],
        user_id=current_user.id,
    )
    await db.commit()
    await db.refresh(published_product, attribute_names=["product"])
    return _serialize_admin_published_product(published_product)


@router.get("/navigation", response_model=List[schemas.StoreNavigationItem])
async def read_navigation(
    db: AsyncSession = Depends(get_db),
    storefront_id: uuid.UUID | None = None,
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    query = select(StoreNavigationItem).where(
        StoreNavigationItem.company_id == current_user.company_id,
        StoreNavigationItem.is_active == True,
    )
    if storefront_id:
        query = query.where(StoreNavigationItem.storefront_id == storefront_id)
    query = query.order_by(StoreNavigationItem.sort_order.asc(), StoreNavigationItem.created_at.asc())
    result = await db.execute(query)
    return result.scalars().all()


@router.post("/navigation", response_model=schemas.StoreNavigationItem)
async def create_navigation_item(
    *,
    db: AsyncSession = Depends(get_db),
    item_in: schemas.StoreNavigationItemCreate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    await _get_storefront_or_404(db, item_in.storefront_id, current_user.company_id)
    if item_in.parent_id:
        await _get_navigation_item_or_404(db, item_in.parent_id, current_user.company_id)
    item = StoreNavigationItem(
        **item_in.model_dump(),
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return item


@router.put("/navigation/{navigation_item_id}", response_model=schemas.StoreNavigationItem)
async def update_navigation_item(
    *,
    db: AsyncSession = Depends(get_db),
    navigation_item_id: uuid.UUID,
    item_in: schemas.StoreNavigationItemUpdate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    item = await _get_navigation_item_or_404(db, navigation_item_id, current_user.company_id)
    for field, value in item_in.model_dump(exclude_unset=True).items():
        setattr(item, field, value)
    item.updated_by_id = current_user.id
    db.add(item)
    await db.commit()
    await db.refresh(item)
    return item


@router.delete("/navigation/{navigation_item_id}", response_model=dict)
async def delete_navigation_item(
    *,
    db: AsyncSession = Depends(get_db),
    navigation_item_id: uuid.UUID,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_content")),
) -> Any:
    item = await _get_navigation_item_or_404(db, navigation_item_id, current_user.company_id)
    await _deactivate_navigation_branch(db, item, current_user.id)
    await db.commit()
    return {"ok": True}


@router.get("/payment-gateways", response_model=List[schemas.StorePaymentGateway])
async def read_payment_gateways(
    db: AsyncSession = Depends(get_db),
    storefront_id: uuid.UUID | None = None,
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    query = select(StorePaymentGateway).where(
        StorePaymentGateway.company_id == current_user.company_id,
        StorePaymentGateway.is_active == True,
    )
    if storefront_id:
        query = query.where(StorePaymentGateway.storefront_id == storefront_id)
    query = query.order_by(StorePaymentGateway.sort_order.asc(), StorePaymentGateway.display_name.asc())
    result = await db.execute(query)
    return [_serialize_admin_payment_gateway(gateway) for gateway in result.scalars().all()]


@router.post("/payment-gateways", response_model=schemas.StorePaymentGateway)
async def create_payment_gateway(
    *,
    db: AsyncSession = Depends(get_db),
    gateway_in: schemas.StorePaymentGatewayCreate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_payments")),
) -> Any:
    await _get_storefront_or_404(db, gateway_in.storefront_id, current_user.company_id)
    payload = gateway_in.model_dump()
    payload["provider"] = _validate_payment_gateway_provider(gateway_in.provider)
    gateway = StorePaymentGateway(
        **payload,
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(gateway)
    await db.commit()
    await db.refresh(gateway)
    return _serialize_admin_payment_gateway(gateway)


async def _get_shipping_destination_or_404(
    db: AsyncSession,
    destination_id: uuid.UUID,
    company_id: uuid.UUID,
) -> StorefrontShippingDestination:
    destination = await db.scalar(
        select(StorefrontShippingDestination).where(
            StorefrontShippingDestination.id == destination_id,
            StorefrontShippingDestination.company_id == company_id,
            StorefrontShippingDestination.is_active == True,
        )
    )
    if not destination:
        raise HTTPException(status_code=404, detail="Destino de envío no encontrado")
    return destination


async def _get_shipping_method_or_404(
    db: AsyncSession,
    method_id: uuid.UUID,
    company_id: uuid.UUID,
) -> StorefrontShippingMethod:
    method = await db.scalar(
        select(StorefrontShippingMethod).where(
            StorefrontShippingMethod.id == method_id,
            StorefrontShippingMethod.company_id == company_id,
            StorefrontShippingMethod.is_active == True,
        )
    )
    if not method:
        raise HTTPException(status_code=404, detail="Método de envío no encontrado")
    return method


async def _get_shipping_rule_or_404(
    db: AsyncSession,
    rule_id: uuid.UUID,
    company_id: uuid.UUID,
) -> StorefrontShippingRule:
    rule = await db.scalar(
        select(StorefrontShippingRule).where(
            StorefrontShippingRule.id == rule_id,
            StorefrontShippingRule.company_id == company_id,
            StorefrontShippingRule.is_active == True,
        )
    )
    if not rule:
        raise HTTPException(status_code=404, detail="Regla de envío no encontrada")
    return rule


def _validate_shipping_method_payload(payload: dict) -> None:
    method_type = str(payload.get("method_type") or "delivery").lower()
    if method_type not in {"delivery", "pickup", "quote"}:
        raise HTTPException(status_code=422, detail="El tipo de método de envío no es válido")
    if payload.get("estimate_min_days") is not None and payload.get("estimate_max_days") is not None:
        if payload["estimate_min_days"] > payload["estimate_max_days"]:
            raise HTTPException(status_code=422, detail="El tiempo mínimo no puede superar al máximo")


@router.get("/shipping/config")
async def read_shipping_config(
    db: AsyncSession = Depends(get_db),
    storefront_id: uuid.UUID | None = None,
    current_user: User = Depends(StorefrontPermissionChecker("view_storefront")),
) -> Any:
    if not storefront_id:
        raise HTTPException(status_code=422, detail="Selecciona una tienda")
    storefront = await _get_storefront_or_404(db, storefront_id, current_user.company_id)
    created = await ensure_default_shipping_configuration(db, storefront, current_user.id)
    destinations_result = await db.execute(
        select(StorefrontShippingDestination).where(
            StorefrontShippingDestination.storefront_id == storefront.id,
            StorefrontShippingDestination.is_active == True,
        ).order_by(StorefrontShippingDestination.sort_order.asc(), StorefrontShippingDestination.state_name.asc(), StorefrontShippingDestination.city_name.asc())
    )
    methods_result = await db.execute(
        select(StorefrontShippingMethod).where(
            StorefrontShippingMethod.storefront_id == storefront.id,
            StorefrontShippingMethod.is_active == True,
        ).order_by(StorefrontShippingMethod.sort_order.asc(), StorefrontShippingMethod.name.asc())
    )
    rules_result = await db.execute(
        select(StorefrontShippingRule).where(
            StorefrontShippingRule.storefront_id == storefront.id,
            StorefrontShippingRule.is_active == True,
        ).order_by(StorefrontShippingRule.priority.asc(), StorefrontShippingRule.created_at.asc())
    )
    if created:
        await db.commit()
    return {
        "destinations": [schemas.StorefrontShippingDestination.model_validate(item) for item in destinations_result.scalars().all()],
        "methods": [schemas.StorefrontShippingMethod.model_validate(item) for item in methods_result.scalars().all()],
        "rules": [schemas.StorefrontShippingRule.model_validate(item) for item in rules_result.scalars().all()],
    }


@router.post("/shipping/destinations", response_model=schemas.StorefrontShippingDestination)
async def create_shipping_destination(
    destination_in: schemas.StorefrontShippingDestinationCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    await _get_storefront_or_404(db, destination_in.storefront_id, current_user.company_id)
    payload = destination_in.model_dump()
    payload["country_code"] = (payload.get("country_code") or "CO").strip().upper()
    payload["destination_type"] = (payload.get("destination_type") or "city").lower()
    if payload["destination_type"] not in {"department", "city"}:
        raise HTTPException(status_code=422, detail="El tipo de destino debe ser departamento o ciudad")
    if payload["destination_type"] == "department":
        payload["city_code"] = None
        payload["city_name"] = None
    elif not payload.get("city_name") and not payload.get("city_code"):
        raise HTTPException(status_code=422, detail="Una ciudad requiere nombre o código")
    destination = StorefrontShippingDestination(
        **payload,
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(destination)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Ese destino ya existe en la tienda") from exc
    await db.refresh(destination)
    return destination


@router.post("/shipping/destinations/import", response_model=dict)
async def import_shipping_destinations(
    storefront_id: uuid.UUID,
    file: UploadFile = File(...),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    """Import shipping departments/cities from an Excel or CSV file."""
    await _get_storefront_or_404(db, storefront_id, current_user.company_id)

    content = await file.read(SHIPPING_IMPORT_MAX_BYTES + 1)
    try:
        dataframe, selected_columns = read_shipping_import(file.filename or "", content)
    except ShippingImportError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    existing_result = await db.execute(
        select(StorefrontShippingDestination).where(
            StorefrontShippingDestination.storefront_id == storefront_id,
            StorefrontShippingDestination.company_id == current_user.company_id,
        )
    )
    existing_destinations = existing_result.scalars().all()
    existing_by_code: dict[tuple[str, str, str, str], StorefrontShippingDestination] = {}
    existing_by_name: dict[tuple[str, str, str, str], StorefrontShippingDestination] = {}

    def add_existing_index(destination: StorefrontShippingDestination) -> None:
        country = (destination.country_code or "CO").strip().upper()
        state_code = (destination.state_code or "").strip().casefold()
        city_code = (destination.city_code or "").strip().casefold()
        state_name = _shipping_destination_name_key(destination.state_name)
        city_name = _shipping_destination_name_key(destination.city_name)
        if state_code or city_code:
            existing_by_code[(country, state_code, city_code, destination.destination_type)] = destination
        existing_by_name[(country, state_name, city_name, destination.destination_type)] = destination

    for existing in existing_destinations:
        add_existing_index(existing)

    created_count = 0
    updated_count = 0
    skipped_count = 0
    errors: list[str] = []

    for index, row in dataframe.iterrows():
        row_number = int(index) + 2
        try:
            parsed = parse_shipping_import_row(row, selected_columns)
            if parsed is None:
                skipped_count += 1
                continue
            country_code = parsed["country_code"]
            state_code = parsed["state_code"]
            state_name = parsed["state_name"]
            city_code = parsed["city_code"]
            city_name = parsed["city_name"]
            destination_type = parsed["destination_type"]
            sort_order = parsed["sort_order"]
            identity_code = (country_code, state_code.casefold(), city_code.casefold(), destination_type)
            identity_name = (
                country_code,
                _shipping_destination_name_key(state_name),
                _shipping_destination_name_key(city_name),
                destination_type,
            )
            destination = existing_by_code.get(identity_code) if (state_code or city_code) else None
            destination = destination or existing_by_name.get(identity_name)
            if destination:
                destination.country_code = country_code
                destination.state_code = state_code or None
                destination.state_name = state_name
                destination.city_code = city_code or None
                destination.city_name = city_name or None
                destination.destination_type = destination_type
                destination.sort_order = sort_order
                destination.is_active = True
                destination.updated_by_id = current_user.id
                updated_count += 1
            else:
                destination = StorefrontShippingDestination(
                    storefront_id=storefront_id,
                    company_id=current_user.company_id,
                    created_by_id=current_user.id,
                    updated_by_id=current_user.id,
                    country_code=country_code,
                    state_code=state_code or None,
                    state_name=state_name,
                    city_code=city_code or None,
                    city_name=city_name or None,
                    destination_type=destination_type,
                    sort_order=sort_order,
                )
                db.add(destination)
                created_count += 1
            add_existing_index(destination)
        except (TypeError, ValueError, OverflowError) as exc:
            errors.append(f"Fila {row_number}: {exc}")

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="El archivo contiene destinos duplicados o datos en conflicto.") from exc

    return {
        "success": True,
        "count": created_count + updated_count,
        "created": created_count,
        "updated": updated_count,
        "skipped": skipped_count,
        "error_count": len(errors),
        "errors": errors[:100],
    }


@router.put("/shipping/destinations/{destination_id}", response_model=schemas.StorefrontShippingDestination)
async def update_shipping_destination(
    destination_id: uuid.UUID,
    destination_in: schemas.StorefrontShippingDestinationUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    destination = await _get_shipping_destination_or_404(db, destination_id, current_user.company_id)
    for field, value in destination_in.model_dump(exclude_unset=True).items():
        setattr(destination, field, value)
    destination.country_code = (destination.country_code or "CO").strip().upper()
    destination.destination_type = (destination.destination_type or "city").lower()
    if destination.destination_type not in {"department", "city"}:
        raise HTTPException(status_code=422, detail="El tipo de destino debe ser departamento o ciudad")
    if destination.destination_type == "department":
        destination.city_code = None
        destination.city_name = None
    elif not destination.city_name and not destination.city_code:
        raise HTTPException(status_code=422, detail="Una ciudad requiere nombre o código")
    destination.updated_by_id = current_user.id
    db.add(destination)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Ese destino ya existe en la tienda") from exc
    await db.refresh(destination)
    return destination


@router.delete("/shipping/destinations/{destination_id}", response_model=dict)
async def delete_shipping_destination(
    destination_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    destination = await _get_shipping_destination_or_404(db, destination_id, current_user.company_id)
    destination.is_active = False
    destination.updated_by_id = current_user.id
    db.add(destination)
    await db.commit()
    return {"ok": True}


@router.post("/shipping/methods", response_model=schemas.StorefrontShippingMethod)
async def create_shipping_method(
    method_in: schemas.StorefrontShippingMethodCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    await _get_storefront_or_404(db, method_in.storefront_id, current_user.company_id)
    payload = method_in.model_dump()
    payload["code"] = payload["code"].strip().lower().replace(" ", "-")
    _validate_shipping_method_payload(payload)
    method = StorefrontShippingMethod(
        **payload,
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(method)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Ese código de método ya existe en la tienda") from exc
    await db.refresh(method)
    return method


@router.put("/shipping/methods/{method_id}", response_model=schemas.StorefrontShippingMethod)
async def update_shipping_method(
    method_id: uuid.UUID,
    method_in: schemas.StorefrontShippingMethodUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    method = await _get_shipping_method_or_404(db, method_id, current_user.company_id)
    for field, value in method_in.model_dump(exclude_unset=True).items():
        setattr(method, field, value)
    method.code = method.code.strip().lower().replace(" ", "-")
    _validate_shipping_method_payload({field: getattr(method, field) for field in ["method_type", "estimate_min_days", "estimate_max_days"]})
    method.updated_by_id = current_user.id
    db.add(method)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Ese código de método ya existe en la tienda") from exc
    await db.refresh(method)
    return method


@router.delete("/shipping/methods/{method_id}", response_model=dict)
async def delete_shipping_method(
    method_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    method = await _get_shipping_method_or_404(db, method_id, current_user.company_id)
    method.is_active = False
    method.is_enabled = False
    method.updated_by_id = current_user.id
    db.add(method)
    await db.commit()
    return {"ok": True}


@router.post("/shipping/rules", response_model=schemas.StorefrontShippingRule)
async def create_shipping_rule(
    rule_in: schemas.StorefrontShippingRuleCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    storefront = await _get_storefront_or_404(db, rule_in.storefront_id, current_user.company_id)
    method = await _get_shipping_method_or_404(db, rule_in.method_id, current_user.company_id)
    if method.storefront_id != storefront.id:
        raise HTTPException(status_code=422, detail="El método no pertenece a la tienda seleccionada")
    validate_shipping_rule_values(rule_in)
    payload = rule_in.model_dump()
    payload["destination_type"] = (payload.get("destination_type") or "global").lower()
    payload["charge_type"] = (payload.get("charge_type") or "flat").lower()
    payload["payment_provider"] = (payload.get("payment_provider") or "").strip().lower() or None
    rule = StorefrontShippingRule(
        **payload,
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id,
    )
    db.add(rule)
    await db.commit()
    await db.refresh(rule)
    return rule


@router.put("/shipping/rules/{rule_id}", response_model=schemas.StorefrontShippingRule)
async def update_shipping_rule(
    rule_id: uuid.UUID,
    rule_in: schemas.StorefrontShippingRuleUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    rule = await _get_shipping_rule_or_404(db, rule_id, current_user.company_id)
    payload = rule_in.model_dump(exclude_unset=True)
    if "method_id" in payload:
        method = await _get_shipping_method_or_404(db, payload["method_id"], current_user.company_id)
        if method.storefront_id != rule.storefront_id:
            raise HTTPException(status_code=422, detail="El método no pertenece a la tienda seleccionada")
    for field, value in payload.items():
        setattr(rule, field, value)
    rule.destination_type = (rule.destination_type or "global").lower()
    rule.charge_type = (rule.charge_type or "flat").lower()
    rule.payment_provider = (rule.payment_provider or "").strip().lower() or None
    validate_shipping_rule_values(rule)
    rule.updated_by_id = current_user.id
    db.add(rule)
    await db.commit()
    await db.refresh(rule)
    return rule


@router.delete("/shipping/rules/{rule_id}", response_model=dict)
async def delete_shipping_rule(
    rule_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront")),
) -> Any:
    rule = await _get_shipping_rule_or_404(db, rule_id, current_user.company_id)
    rule.is_active = False
    rule.is_enabled = False
    rule.updated_by_id = current_user.id
    db.add(rule)
    await db.commit()
    return {"ok": True}


@router.put("/payment-gateways/{gateway_id}", response_model=schemas.StorePaymentGateway)
async def update_payment_gateway(
    *,
    db: AsyncSession = Depends(get_db),
    gateway_id: uuid.UUID,
    gateway_in: schemas.StorePaymentGatewayUpdate,
    current_user: User = Depends(StorefrontPermissionChecker("manage_storefront_payments")),
) -> Any:
    gateway = await _get_payment_gateway_or_404(db, gateway_id, current_user.company_id)
    for field, value in gateway_in.model_dump(exclude_unset=True).items():
        if field == "secret_key_encrypted" and not value:
            continue
        if field == "extra_config" and value is not None:
            value = {**(gateway.extra_config or {}), **value}
        setattr(gateway, field, value)
    gateway.updated_by_id = current_user.id
    db.add(gateway)
    await db.commit()
    await db.refresh(gateway)
    return _serialize_admin_payment_gateway(gateway)


@router.get("/public/{storefront_id}/assets/{asset_path:path}")
async def read_public_storefront_asset(
    storefront_id: uuid.UUID,
    asset_path: str,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> FileResponse:
    """Serve only image files referenced by this storefront or its preview draft."""
    storefront = await _get_public_storefront_by_id(db, storefront_id, preview_token)
    asset_url, file_path = _resolve_public_asset_path(asset_path)
    if not await _public_asset_is_referenced(db, storefront, asset_url, preview_token):
        raise HTTPException(status_code=404, detail="Asset not found")
    return FileResponse(
        file_path,
        media_type=mimetypes.guess_type(file_path.name)[0] or "application/octet-stream",
        headers={
            "Cache-Control":
                "private, no-store" if preview_token else "public, max-age=31536000, immutable"
        },
    )


@router.get("/public/by-subdomain/{subdomain}", response_model=schemas.PublicStorefront)
async def read_public_storefront_by_subdomain(
    subdomain: str,
    response: Response,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    _set_public_cache_headers(response, preview_token, PUBLIC_STOREFRONT_CACHE_MAX_AGE)
    storefront = await _get_public_storefront_by_subdomain(db, subdomain, preview_token)
    company = await _get_company_for_storefront(db, storefront)
    return schemas.PublicStorefront(
        canonical_domain=await _primary_public_domain(db, storefront.id),
        id=storefront.id,
        name=storefront.name,
        slug=storefront.slug,
        subdomain=storefront.subdomain,
        theme_key=storefront.theme_key,
        theme_settings=storefront.theme_settings or {},
        theme_document=await _published_theme_document(db, storefront),
        theme_documents=await _published_theme_documents(db, storefront),
        checkout_settings=normalize_checkout_settings(storefront.checkout_settings, storefront.theme_settings),
        seo_settings=storefront.seo_settings or {},
        currency=storefront.currency,
        language=storefront.language,
        branding=_serialize_public_branding(storefront, company),
    )


@router.get("/public/by-domain/{domain}", response_model=schemas.PublicStorefront)
async def read_public_storefront_by_domain(
    domain: str,
    response: Response,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    _set_public_cache_headers(response, preview_token, PUBLIC_STOREFRONT_CACHE_MAX_AGE)
    storefront = await _get_public_storefront_by_domain(db, domain, preview_token)
    company = await _get_company_for_storefront(db, storefront)
    return schemas.PublicStorefront(
        canonical_domain=await _primary_public_domain(db, storefront.id),
        id=storefront.id,
        name=storefront.name,
        slug=storefront.slug,
        subdomain=storefront.subdomain,
        theme_key=storefront.theme_key,
        theme_settings=storefront.theme_settings or {},
        theme_document=await _published_theme_document(db, storefront),
        theme_documents=await _published_theme_documents(db, storefront),
        checkout_settings=normalize_checkout_settings(storefront.checkout_settings, storefront.theme_settings),
        seo_settings=storefront.seo_settings or {},
        currency=storefront.currency,
        language=storefront.language,
        branding=_serialize_public_branding(storefront, company),
    )


@router.get("/public/certificate-authorization")
async def authorize_storefront_certificate(
    domain: str,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Caddy on-demand TLS callback. Never authorize an unverified hostname."""
    try:
        host = _normalize_custom_domain(domain)
    except HTTPException:
        raise HTTPException(status_code=404, detail="Unknown storefront")

    platform_domain, _ = _platform_storefront_host_and_port()
    if platform_domain and host.endswith(f".{platform_domain}"):
        subdomain = host[: -(len(platform_domain) + 1)]
        await _get_storefront_for_certificate_by_subdomain(db, subdomain)
    else:
        await _get_storefront_for_certificate_by_domain(db, host)
    return {"ok": True}


@router.get("/public/{storefront_id}", response_model=schemas.PublicStorefront)
async def read_public_storefront(
    storefront_id: uuid.UUID,
    response: Response,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    _set_public_cache_headers(response, preview_token, PUBLIC_STOREFRONT_CACHE_MAX_AGE)
    storefront = await _get_public_storefront_by_id(db, storefront_id, preview_token)
    company = await _get_company_for_storefront(db, storefront)
    return schemas.PublicStorefront(
        canonical_domain=await _primary_public_domain(db, storefront.id),
        id=storefront.id,
        name=storefront.name,
        slug=storefront.slug,
        subdomain=storefront.subdomain,
        theme_key=storefront.theme_key,
        theme_settings=storefront.theme_settings or {},
        theme_document=await _published_theme_document(db, storefront),
        theme_documents=await _published_theme_documents(db, storefront),
        checkout_settings=normalize_checkout_settings(storefront.checkout_settings, storefront.theme_settings),
        seo_settings=storefront.seo_settings or {},
        currency=storefront.currency,
        language=storefront.language,
        branding=_serialize_public_branding(storefront, company),
    )


@router.get(
    "/public/{storefront_id}/tracking",
    response_model=list[schemas.PublicTrackingIntegration],
)
async def read_public_tracking_integrations(
    storefront_id: uuid.UUID,
    response: Response,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    """Return only browser-safe tracking identifiers for enabled apps."""
    _set_public_cache_headers(response, preview_token, 30)
    storefront = await _get_public_storefront_by_id(db, storefront_id, preview_token)
    if not storefront.company_id:
        return []

    rows = (
        await db.execute(
            select(CompanyAppInstall, AppDefinition)
            .join(AppDefinition, AppDefinition.id == CompanyAppInstall.app_id)
            .where(
                CompanyAppInstall.company_id == storefront.company_id,
                CompanyAppInstall.is_enabled == True,
                AppDefinition.is_active == True,
                AppDefinition.slug.in_(["google-analytics", "google-tag-manager", "meta-pixel", "tiktok-pixel"]),
            )
        )
    ).all()

    integrations: list[schemas.PublicTrackingIntegration] = []
    for install, app in rows:
        app_settings = install.settings if isinstance(install.settings, dict) else {}
        browser_enabled = app_settings.get("enabled") is True
        server_side_enabled = app_settings.get("server_side_enabled") is True
        if not browser_enabled and not server_side_enabled:
            continue

        identifier_key = {
            "google-analytics": "measurement_id",
            "google-tag-manager": "container_id",
        }.get(app.slug, "pixel_id")
        raw_tracking_id = str(app_settings.get(identifier_key) or "").strip()
        if app.slug == "google-analytics":
            valid_tracking_id = re.fullmatch(r"G-[A-Z0-9]+", raw_tracking_id.upper())
            provider = "google_analytics"
            consent_category = "analytics"
        elif app.slug == "google-tag-manager":
            valid_tracking_id = re.fullmatch(r"GTM-[A-Z0-9]+", raw_tracking_id.upper())
            provider = "google_tag_manager"
            consent_category = "marketing"
        elif app.slug == "meta-pixel":
            valid_tracking_id = re.fullmatch(r"[0-9]{5,32}", raw_tracking_id)
            provider = "meta"
            consent_category = "marketing"
        else:
            valid_tracking_id = re.fullmatch(r"[A-Za-z0-9]{8,40}", raw_tracking_id)
            provider = "tiktok"
            consent_category = "marketing"

        if not valid_tracking_id:
            continue
        integrations.append(
            schemas.PublicTrackingIntegration(
                provider=provider,
                app_slug=app.slug,
                tracking_id=raw_tracking_id.upper()
                if app.slug in {"google-analytics", "google-tag-manager"}
                else raw_tracking_id,
                enabled=browser_enabled,
                track_ecommerce=app_settings.get("track_ecommerce") is not False,
                server_side_enabled=server_side_enabled,
                consent_category=consent_category,
            )
        )

    return integrations


@router.post(
    "/public/{storefront_id}/tracking/events",
    response_model=schemas.PublicTrackingEventResponse,
    status_code=202,
)
@limiter.limit("120/minute")
async def collect_public_tracking_event(
    request: Request,
    storefront_id: uuid.UUID,
    payload: schemas.PublicTrackingEventRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Queue consented browser events for configured server-side providers."""
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    if not storefront.company_id:
        return {"accepted": False}

    consent = payload.consent
    if not consent.analytics and not consent.marketing:
        return {"accepted": False}

    installs_result = await db.execute(
        select(CompanyAppInstall, AppDefinition)
        .join(AppDefinition, AppDefinition.id == CompanyAppInstall.app_id)
        .where(
            CompanyAppInstall.company_id == storefront.company_id,
            CompanyAppInstall.is_enabled == True,
            AppDefinition.is_active == True,
            AppDefinition.slug.in_(["google-analytics", "meta-pixel", "tiktok-pixel"]),
        )
    )
    has_destination = False
    for install, app in installs_result.all():
        app_settings = install.settings if isinstance(install.settings, dict) else {}
        if app_settings.get("server_side_enabled") is not True:
            continue
        consent_key = "analytics" if app.slug == "google-analytics" else "marketing"
        if getattr(consent, consent_key) is not True:
            continue
        if payload.name != "page_view" and app_settings.get("track_ecommerce") is False:
            continue
        has_destination = True
        break

    if not has_destination:
        return {"accepted": False}

    enqueue_storefront_tracking_event(
        db,
        storefront_id=storefront.id,
        company_id=storefront.company_id,
        event=payload.model_dump(),
    )
    try:
        await db.commit()
    except IntegrityError:
        # A repeated event_id is already safely queued; treat it as accepted.
        await db.rollback()
    return {"accepted": True}


@router.get("/public/{storefront_id}/shipping/config", response_model=schemas.PublicShippingConfig)
async def read_public_shipping_config(
    storefront_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id, preview_token)
    created = await ensure_default_shipping_configuration(db, storefront)
    if created:
        await db.commit()
    destinations_result = await db.execute(
        select(StorefrontShippingDestination).where(
            StorefrontShippingDestination.storefront_id == storefront.id,
            StorefrontShippingDestination.is_active == True,
        ).order_by(StorefrontShippingDestination.sort_order.asc(), StorefrontShippingDestination.state_name.asc(), StorefrontShippingDestination.city_name.asc())
    )
    methods_result = await db.execute(
        select(StorefrontShippingMethod).where(
            StorefrontShippingMethod.storefront_id == storefront.id,
            StorefrontShippingMethod.is_active == True,
            StorefrontShippingMethod.is_enabled == True,
        ).order_by(StorefrontShippingMethod.sort_order.asc(), StorefrontShippingMethod.name.asc())
    )
    return schemas.PublicShippingConfig(
        destinations=[schemas.PublicShippingDestination.model_validate(item) for item in destinations_result.scalars().all()],
        methods=[schemas.PublicShippingMethod.model_validate(item) for item in methods_result.scalars().all()],
    )


@router.post("/public/{storefront_id}/auth/register", response_model=schemas.PublicStorefrontAuthResponse)
@limiter.limit("5/minute")
async def register_public_storefront_account(
    request: Request,
    storefront_id: uuid.UUID,
    payload: schemas.PublicStorefrontRegisterRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    email = payload.email.strip().lower()

    existing = await db.execute(
        select(StorefrontCustomerAccount).where(
            StorefrontCustomerAccount.storefront_id == storefront.id,
            func.lower(StorefrontCustomerAccount.email) == email,
        )
    )
    if existing.scalars().first():
        raise HTTPException(status_code=400, detail="The email is already registered")

    client_result = await db.execute(
        select(Client).where(
            Client.company_id == storefront.company_id,
            func.lower(Client.email) == email,
            Client.is_active == True,
        )
    )
    client = client_result.scalars().first()
    if not client:
        client = Client(
            name=payload.full_name.strip(),
            email=email,
            status="active",
            notes="Created from storefront registration",
            company_id=storefront.company_id,
        )
        db.add(client)
        await db.flush()
    else:
        client.name = payload.full_name.strip()

    account = StorefrontCustomerAccount(
        storefront_id=storefront.id,
        client_id=client.id,
        email=email,
        hashed_password=security.get_password_hash(payload.password),
        full_name=payload.full_name.strip(),
        company_id=storefront.company_id,
        is_active=True,
    )
    db.add(account)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="The email is already registered") from exc
    await db.refresh(account)

    return schemas.PublicStorefrontAuthResponse(
        access_token=_create_storefront_access_token(account, storefront),
        token_type="bearer",
        user=_serialize_public_account_user(account),
    )


@router.post("/public/{storefront_id}/auth/login", response_model=schemas.PublicStorefrontAuthResponse)
@limiter.limit("8/minute")
async def login_public_storefront_account(
    request: Request,
    storefront_id: uuid.UUID,
    payload: schemas.PublicStorefrontLoginRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)

    result = await db.execute(
        select(StorefrontCustomerAccount).where(
            StorefrontCustomerAccount.storefront_id == storefront.id,
            func.lower(StorefrontCustomerAccount.email) == payload.email.strip().lower(),
            StorefrontCustomerAccount.is_active == True,
        )
    )
    account = result.scalars().first()
    if not account or not security.verify_password(payload.password, account.hashed_password):
        raise HTTPException(status_code=400, detail="Incorrect email or password")

    return schemas.PublicStorefrontAuthResponse(
        access_token=_create_storefront_access_token(account, storefront),
        token_type="bearer",
        user=_serialize_public_account_user(account),
    )


@router.post("/public/{storefront_id}/auth/password-recovery", response_model=schemas.Msg)
@limiter.limit("3/minute")
async def recover_public_storefront_account_password(
    request: Request,
    storefront_id: uuid.UUID,
    payload: schemas.PublicStorefrontPasswordRecoveryRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    result = await db.execute(
        select(StorefrontCustomerAccount).where(
            StorefrontCustomerAccount.storefront_id == storefront.id,
            func.lower(StorefrontCustomerAccount.email) == payload.email.strip().lower(),
            StorefrontCustomerAccount.is_active == True,
        )
    )
    account = result.scalars().first()

    if account:
        reset_token = auth.create_access_token(
            data={
                "sub": str(account.id),
                "customer_account_id": str(account.id),
                "type": "storefront_reset",
                "storefront_id": str(storefront.id),
                "scope": "storefront",
            },
            expires_delta=timedelta(hours=1),
        )
        await EmailService.send_storefront_reset_password_email(
            email_to=account.email,
            token=reset_token,
            storefront_name=storefront.name,
            reset_link=_storefront_reset_link(storefront, reset_token),
        )

    return schemas.Msg(msg="If the email exists, a recovery email has been sent.")


@router.post("/public/{storefront_id}/auth/reset-password", response_model=schemas.Msg)
@limiter.limit("5/minute")
async def reset_public_storefront_account_password(
    request: Request,
    storefront_id: uuid.UUID,
    payload: schemas.PublicStorefrontPasswordResetRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    try:
        token_payload = auth.jwt.decode(payload.token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        account_id = token_payload.get("customer_account_id") or token_payload.get("sub")
        token_type = token_payload.get("type")
        token_storefront_id = token_payload.get("storefront_id")
        scope = token_payload.get("scope")
        if (
            not account_id
            or token_type != "storefront_reset"
            or scope != "storefront"
            or token_storefront_id != str(storefront.id)
        ):
            raise HTTPException(status_code=400, detail="Invalid token")
    except Exception:
        raise HTTPException(status_code=400, detail="Invalid or expired token")

    try:
        account_uuid = uuid.UUID(str(account_id))
    except (TypeError, ValueError):
        raise HTTPException(status_code=400, detail="Invalid or expired token")

    result = await db.execute(
        select(StorefrontCustomerAccount).where(
            StorefrontCustomerAccount.id == account_uuid,
            StorefrontCustomerAccount.storefront_id == storefront.id,
            StorefrontCustomerAccount.is_active == True,
        )
    )
    account = result.scalars().first()
    if not account:
        raise HTTPException(status_code=404, detail="Storefront account not found")

    account.hashed_password = security.get_password_hash(payload.new_password)
    db.add(account)
    await db.commit()
    return schemas.Msg(msg="Password updated successfully")


@router.get("/public/{storefront_id}/account/me", response_model=schemas.PublicStorefrontAccountUser)
async def read_public_storefront_account_me(
    storefront_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_account: StorefrontCustomerAccount = Depends(auth.get_current_storefront_customer),
) -> Any:
    _, account = await _get_current_storefront_customer(storefront_id, db, current_account)
    return _serialize_public_account_user(account)


@router.put("/public/{storefront_id}/account/profile", response_model=schemas.PublicStorefrontAccountUser)
async def update_public_storefront_account_profile(
    storefront_id: uuid.UUID,
    payload: schemas.PublicStorefrontAccountProfileUpdate,
    db: AsyncSession = Depends(get_db),
    current_account: StorefrontCustomerAccount = Depends(auth.get_current_storefront_customer),
) -> Any:
    _, account = await _get_current_storefront_customer(storefront_id, db, current_account)
    account.full_name = payload.full_name.strip()
    if account.client_id:
        client = await db.get(Client, account.client_id)
        if client:
            client.name = account.full_name
            db.add(client)
    db.add(account)
    await db.commit()
    await db.refresh(account)
    return _serialize_public_account_user(account)


@router.put("/public/{storefront_id}/account/password", response_model=schemas.Msg)
@limiter.limit("5/minute")
async def change_public_storefront_account_password(
    request: Request,
    storefront_id: uuid.UUID,
    payload: schemas.PublicStorefrontAccountPasswordChange,
    db: AsyncSession = Depends(get_db),
    current_account: StorefrontCustomerAccount = Depends(auth.get_current_storefront_customer),
) -> Any:
    _, account = await _get_current_storefront_customer(storefront_id, db, current_account)
    if not security.verify_password(payload.current_password, account.hashed_password):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    if payload.current_password == payload.new_password:
        raise HTTPException(status_code=400, detail="New password must be different")

    account.hashed_password = security.get_password_hash(payload.new_password)
    db.add(account)
    await db.commit()
    return schemas.Msg(msg="Password updated successfully")


@router.get("/public/{storefront_id}/account/orders", response_model=List[schemas.PublicStorefrontAccountOrder])
async def read_public_storefront_account_orders(
    storefront_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_account: StorefrontCustomerAccount = Depends(auth.get_current_storefront_customer),
) -> Any:
    storefront, account = await _get_current_storefront_customer(storefront_id, db, current_account)
    result = await db.execute(
        select(StorefrontOrder)
        .options(
            selectinload(StorefrontOrder.sale)
            .selectinload(Sale.items)
            .selectinload(SaleItem.product)
        )
        .where(
            StorefrontOrder.storefront_id == storefront.id,
            StorefrontOrder.company_id == storefront.company_id,
            StorefrontOrder.is_active == True,
            or_(
                StorefrontOrder.customer_account_id == account.id,
                StorefrontOrder.customer_email == account.email.lower(),
            ),
        )
        .order_by(StorefrontOrder.created_at.desc())
    )
    storefront_orders = result.scalars().unique().all()

    orders: list[schemas.PublicStorefrontAccountOrder] = []
    seen_sale_ids: set[uuid.UUID] = set()
    for storefront_order in storefront_orders:
        sale = storefront_order.sale
        if not sale:
            continue
        seen_sale_ids.add(sale.id)
        first_title = sale.items[0].product.name if sale.items and sale.items[0].product else "Order"
        orders.append(
            schemas.PublicStorefrontAccountOrder(
                order_id=sale.id,
                order_code=str(sale.id).split("-")[0].upper(),
                created_at=sale.created_at,
                status=_map_sale_status_to_order_status(sale.status),
                payment_status=storefront_order.payment_status,
                delivered_at=sale.delivered_at,
                title=first_title,
                total=float(sale.total or 0.0),
                currency=storefront.currency,
                shipping_line1=storefront_order.shipping_line1,
                shipping_city=storefront_order.shipping_city,
                shipping_state=storefront_order.shipping_state,
                shipping_country=storefront_order.shipping_country,
                shipping_postal_code=storefront_order.shipping_postal_code,
            )
        )

    legacy_result = await db.execute(
        select(Sale)
        .options(selectinload(Sale.items).selectinload(SaleItem.product))
        .where(
            Sale.company_id == storefront.company_id,
            Sale.notes.ilike(f"%storefront_id={storefront.id}%"),
            Sale.notes.ilike(f"%<{account.email}>%"),
            Sale.is_active == True,
        )
        .order_by(Sale.created_at.desc())
    )
    for sale in legacy_result.scalars().unique().all():
        if sale.id in seen_sale_ids:
            continue
        first_title = sale.items[0].product.name if sale.items and sale.items[0].product else "Order"
        orders.append(
            schemas.PublicStorefrontAccountOrder(
                order_id=sale.id,
                order_code=str(sale.id).split("-")[0].upper(),
                created_at=sale.created_at,
                status=_map_sale_status_to_order_status(sale.status),
                payment_status=None,
                delivered_at=sale.delivered_at,
                title=first_title,
                total=float(sale.total or 0.0),
                currency=storefront.currency,
                shipping_line1=_extract_note_value(sale.notes, "address"),
                shipping_city=_extract_note_value(sale.notes, "city"),
                shipping_state=_extract_note_value(sale.notes, "state"),
                shipping_country=_extract_note_value(sale.notes, "country"),
                shipping_postal_code=_extract_note_value(sale.notes, "postal_code"),
            )
        )

    orders.sort(key=lambda order: order.created_at, reverse=True)
    return orders


@router.get(
    "/public/{storefront_id}/account/orders/{sale_id}",
    response_model=schemas.PublicStorefrontAccountOrderDetail,
)
async def read_public_storefront_account_order_detail(
    storefront_id: uuid.UUID,
    sale_id: uuid.UUID,
    db: AsyncSession = Depends(get_db),
    current_account: StorefrontCustomerAccount = Depends(auth.get_current_storefront_customer),
) -> Any:
    storefront, account = await _get_current_storefront_customer(storefront_id, db, current_account)
    storefront_order_result = await db.execute(
        select(StorefrontOrder)
        .options(
            selectinload(StorefrontOrder.sale)
            .selectinload(Sale.items)
            .selectinload(SaleItem.product),
            selectinload(StorefrontOrder.sale)
            .selectinload(Sale.items)
            .selectinload(SaleItem.variant),
        )
        .where(
            StorefrontOrder.sale_id == sale_id,
            StorefrontOrder.storefront_id == storefront.id,
            StorefrontOrder.company_id == storefront.company_id,
            StorefrontOrder.is_active == True,
            or_(
                StorefrontOrder.customer_account_id == account.id,
                StorefrontOrder.customer_email == account.email.lower(),
            ),
        )
    )
    storefront_order = storefront_order_result.scalar_one_or_none()
    if storefront_order:
        sale = storefront_order.sale
        payment_status = storefront_order.payment_status
        currency = storefront_order.currency or storefront.currency
        shipping_line1 = storefront_order.shipping_line1
        shipping_city = storefront_order.shipping_city
        shipping_state = storefront_order.shipping_state
        shipping_country = storefront_order.shipping_country
        shipping_postal_code = storefront_order.shipping_postal_code
    else:
        legacy_result = await db.execute(
            select(Sale)
            .options(
                selectinload(Sale.items).selectinload(SaleItem.product),
                selectinload(Sale.items).selectinload(SaleItem.variant),
            )
            .where(
                Sale.id == sale_id,
                Sale.company_id == storefront.company_id,
                Sale.notes.ilike(f"%storefront_id={storefront.id}%"),
                Sale.notes.ilike(f"%<{account.email.lower()}>%"),
                Sale.is_active == True,
            )
        )
        sale = legacy_result.scalar_one_or_none()
        if not sale:
            raise HTTPException(status_code=404, detail="Order not found")
        payment_status = None
        currency = storefront.currency
        shipping_line1 = _extract_note_value(sale.notes, "address")
        shipping_city = _extract_note_value(sale.notes, "city")
        shipping_state = _extract_note_value(sale.notes, "state")
        shipping_country = _extract_note_value(sale.notes, "country")
        shipping_postal_code = _extract_note_value(sale.notes, "postal_code")

    if not sale:
        raise HTTPException(status_code=404, detail="Order not found")
    package_result = await db.execute(
        select(SalePackage)
        .where(SalePackage.sale_id == sale.id, SalePackage.is_active == True)
        .order_by(SalePackage.created_at.asc())
    )
    packages = package_result.scalars().all()
    return schemas.PublicStorefrontAccountOrderDetail(
        order_id=sale.id,
        order_code=str(sale.id).split("-")[0].upper(),
        created_at=sale.created_at,
        status=_map_sale_status_to_order_status(sale.status),
        payment_status=payment_status,
        delivered_at=sale.delivered_at,
        title=(sale.items[0].product.name if sale.items and sale.items[0].product else "Order"),
        total=float(sale.total or 0),
        currency=currency,
        shipping_line1=shipping_line1,
        shipping_city=shipping_city,
        shipping_state=shipping_state,
        shipping_country=shipping_country,
        shipping_postal_code=shipping_postal_code,
        lines=[
            schemas.PublicStorefrontAccountOrderLine(
                product_name=item.product.name if item.product else "Product",
                variant_name=item.variant.name if item.variant else None,
                sku=item.variant.sku if item.variant else None,
                quantity=float(item.quantity or 0),
                unit_price=float(item.price or 0),
                discount=float(item.discount or 0),
                total=float(item.total or 0),
            )
            for item in sale.items
        ],
        subtotal=float(sale.subtotal or 0),
        shipping_amount=float(sale.shipping_cost or 0),
        tax=float(sale.tax or 0),
        discount=float(sale.discount or 0),
        packages=[
            schemas.PublicStorefrontAccountOrderPackage(
                carrier=package.carrier,
                service_level=package.service_level,
                tracking_number=package.tracking_number,
            )
            for package in packages
        ],
    )


@router.post("/public/{storefront_id}/contact", response_model=schemas.Msg)
@limiter.limit("5/minute")
async def send_public_storefront_contact_message(
    request: Request,
    storefront_id: uuid.UUID,
    payload: schemas.PublicStorefrontContactRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    company = await _get_company_for_storefront(db, storefront)
    branding = _serialize_public_branding(storefront, company)
    destination = branding.support_email or (company.email if company else None)

    if not destination:
        raise HTTPException(status_code=503, detail="Storefront support email is not configured")

    full_name = f"{payload.first_name.strip()} {payload.last_name.strip()}".strip()
    subject = payload.subject.strip() if payload.subject else f"Contact form from {storefront.name}"
    html_content = f"""
    <html>
      <body style="font-family: Arial, sans-serif;">
        <div style="max-width: 640px; margin: 0 auto; padding: 24px;">
          <h2 style="color: #1a237e;">{storefront.name} Contact Message</h2>
          <p><strong>Name:</strong> {full_name}</p>
          <p><strong>Email:</strong> {payload.email}</p>
          <p><strong>Phone:</strong> {payload.phone or "-"}</p>
          <p><strong>Subject:</strong> {subject}</p>
          <hr />
          <p style="white-space: pre-wrap;">{payload.message.strip()}</p>
        </div>
      </body>
    </html>
    """
    await EmailService.send_email(destination, subject, html_content)
    return schemas.Msg(msg="Your message has been sent successfully")


@router.post("/public/{storefront_id}/newsletter", response_model=schemas.Msg)
@limiter.limit("5/minute")
async def subscribe_public_storefront_newsletter(
    request: Request,
    storefront_id: uuid.UUID,
    payload: schemas.PublicNewsletterSubscriptionRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    email = str(payload.email).strip().lower()
    subscription = await db.scalar(
        select(StorefrontNewsletterSubscription).where(
            StorefrontNewsletterSubscription.storefront_id == storefront.id,
            StorefrontNewsletterSubscription.email == email,
        )
    )

    if subscription:
        if not subscription.is_active:
            subscription.is_active = True
            subscription.subscribed_at = datetime.utcnow()
            subscription.company_id = storefront.company_id
            db.add(subscription)
            await db.commit()
        return schemas.Msg(msg="Ya estabas registrado. Te mantendremos al tanto.")

    db.add(
        StorefrontNewsletterSubscription(
            storefront_id=storefront.id,
            company_id=storefront.company_id,
            email=email,
            source="home",
        )
    )
    try:
        await db.commit()
    except IntegrityError:
        # A repeated click or concurrent request is still a successful opt-in.
        await db.rollback()

    return schemas.Msg(msg="¡Listo! Te registramos para recibir novedades y ofertas.")


@router.get("/public/{storefront_id}/navigation", response_model=List[schemas.PublicStoreNavigationItem])
async def read_public_navigation(
    storefront_id: uuid.UUID,
    response: Response,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    # Navigation is a small response and is edited from the admin. Do not let
    # the browser or Cloudflare keep an old tree after a menu item is saved.
    response.headers["Cache-Control"] = "private, no-store"
    await _get_public_storefront_by_id(db, storefront_id, preview_token)
    result = await db.execute(
        select(StoreNavigationItem).where(
            StoreNavigationItem.storefront_id == storefront_id,
            StoreNavigationItem.is_active == True,
            StoreNavigationItem.is_visible == True,
        ).order_by(StoreNavigationItem.sort_order.asc(), StoreNavigationItem.created_at.asc())
    )
    return [
        schemas.PublicStoreNavigationItem(
            id=item.id,
            parent_id=item.parent_id,
            label=item.label,
            item_type=item.item_type,
            reference_id=item.reference_id,
            url=item.url,
            sort_order=item.sort_order,
        )
        for item in result.scalars().all()
    ]


@router.get("/public/{storefront_id}/payment-gateways", response_model=List[schemas.PublicStorePaymentGateway])
async def read_public_payment_gateways(
    storefront_id: uuid.UUID,
    response: Response,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    response.headers["Cache-Control"] = "private, no-store"
    await _get_public_storefront_by_id(db, storefront_id, preview_token)
    result = await db.execute(
        select(StorePaymentGateway).where(
            StorePaymentGateway.storefront_id == storefront_id,
            StorePaymentGateway.is_active == True,
            StorePaymentGateway.is_enabled == True,
            StorePaymentGateway.provider.in_(SUPPORTED_PUBLIC_PAYMENT_PROVIDERS),
        ).order_by(StorePaymentGateway.sort_order.asc(), StorePaymentGateway.display_name.asc())
    )
    gateways = result.scalars().all()
    return [
        schemas.PublicStorePaymentGateway(
            id=gateway.id,
            provider=gateway.provider,
            display_name=gateway.display_name,
            is_sandbox=gateway.is_sandbox,
            sort_order=gateway.sort_order,
            checkout_flow=_gateway_checkout_flow(gateway.provider, gateway.extra_config or {}),
            public_config={
                "redirect_url": (gateway.extra_config or {}).get("redirect_url"),
                "checkout_url": (gateway.extra_config or {}).get("checkout_url"),
                "checkout_icon_url": (gateway.extra_config or {}).get("checkout_icon_url"),
                "checkout_description": (gateway.extra_config or {}).get("checkout_description"),
                "checkout_accent": (gateway.extra_config or {}).get("checkout_accent"),
                # Addi's widget only needs the public ally identifier. Never
                # expose client secrets or callback credentials here.
                "ally_slug": (
                    str(
                        gateway.merchant_id
                        or (gateway.extra_config or {}).get("ally_slug")
                        or ""
                    ).strip()
                    or None
                    if gateway.provider == "addi"
                    else None
                ),
            },
        )
        for gateway in gateways
    ]


@router.get("/public/{storefront_id}/collections", response_model=List[schemas.PublicCollection])
async def read_public_collections(
    storefront_id: uuid.UUID,
    response: Response,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    _set_public_cache_headers(response, preview_token, PUBLIC_STOREFRONT_CACHE_MAX_AGE)
    await _get_public_storefront_by_id(db, storefront_id, preview_token)
    result = await db.execute(
        select(StoreCollection).where(
            StoreCollection.storefront_id == storefront_id,
            StoreCollection.is_active == True,
            StoreCollection.is_visible == True,
        ).order_by(StoreCollection.sort_order.asc(), StoreCollection.name.asc())
    )
    return [
        schemas.PublicCollection(
            id=collection.id,
            storefront_id=collection.storefront_id,
            name=collection.name,
            slug=collection.slug,
            description=collection.description,
            image_url=collection.image_url,
            is_featured=collection.is_featured,
            products=[],
        )
        for collection in result.scalars().all()
    ]


@router.get("/public/{storefront_id}/collections/{slug}", response_model=schemas.PublicCollection)
async def read_public_collection_detail(
    storefront_id: uuid.UUID,
    slug: str,
    response: Response,
    db: AsyncSession = Depends(get_db),
    include_products: bool = True,
    preview_token: str | None = None,
) -> Any:
    _set_public_cache_headers(response, preview_token, PUBLIC_CATALOG_CACHE_MAX_AGE)
    collection = await _get_public_collection_or_404(db, storefront_id, slug, preview_token)
    if not include_products:
        return schemas.PublicCollection(
            id=collection.id,
            storefront_id=collection.storefront_id,
            name=collection.name,
            slug=collection.slug,
            description=collection.description,
            image_url=collection.image_url,
            is_featured=collection.is_featured,
            products=[],
        )

    storefront = await _get_public_storefront_by_id(db, storefront_id, preview_token)
    result = await db.execute(
        select(StoreCollectionProduct)
        .options(
            selectinload(StoreCollectionProduct.published_product)
            .selectinload(PublishedProduct.product)
            .selectinload(Product.images),
            selectinload(StoreCollectionProduct.published_product)
            .selectinload(PublishedProduct.product)
            .selectinload(Product.category),
            selectinload(StoreCollectionProduct.published_product)
            .selectinload(PublishedProduct.product)
            .selectinload(Product.brand),
            selectinload(StoreCollectionProduct.published_product)
            .selectinload(PublishedProduct.product)
            .selectinload(Product.variants),
        )
        .where(
            StoreCollectionProduct.collection_id == collection.id,
            StoreCollectionProduct.is_active == True,
        )
        .order_by(StoreCollectionProduct.sort_order.asc(), StoreCollectionProduct.created_at.asc())
    )
    links = result.scalars().all()
    stock_map = await _get_storefront_stock_map(
        db,
        storefront,
        [link.published_product.product_id for link in links if link.published_product and link.published_product.product],
    )
    pricing_context = await load_price_list_context(
        db,
        storefront.price_list_id,
        [link.published_product.product_id for link in links if link.published_product and link.published_product.product],
    )
    promotion_context = await load_storefront_promotion_context(
        db,
        storefront.id,
        [link.published_product.id for link in links if link.published_product and link.published_product.product],
    )

    products: list[schemas.PublicProduct] = []
    for link in links:
        published_product = link.published_product
        if (
            not published_product
            or not published_product.is_active
            or not published_product.is_published
            or not published_product.product
            or not _public_product_has_available_stock(published_product.product, stock_map)
        ):
            continue
        products.append(
            _serialize_public_product(
                published_product,
                published_product.product,
                stock_map,
                pricing=resolve_product_pricing(pricing_context, published_product.product),
                promotion=promotion_context.by_published_product.get(published_product.id),
            )
        )
    return schemas.PublicCollection(
        id=collection.id,
        storefront_id=collection.storefront_id,
        name=collection.name,
        slug=collection.slug,
        description=collection.description,
        image_url=collection.image_url,
        is_featured=collection.is_featured,
        products=products,
    )




@router.get("/public/{storefront_id}/products", response_model=schemas.PublicCatalogResponse)
async def read_public_products(
    storefront_id: uuid.UUID,
    response: Response,
    db: AsyncSession = Depends(get_db),
    collection: str | None = None,
    category: str | None = None,
    brand: str | None = None,
    q: str | None = None,
    type: str | None = None,
    size: str | None = None,
    color: str | None = None,
    min_price: float | None = None,
    max_price: float | None = None,
    sort: str = "latest",
    page: int = 1,
    page_size: int = 12,
    include_facets: bool = True,
    product_ids: str | None = None,
    preview_token: str | None = None,
) -> Any:
    _set_public_cache_headers(response, preview_token, PUBLIC_CATALOG_CACHE_MAX_AGE)
    storefront = await _get_public_storefront_by_id(db, storefront_id, preview_token)
    # Resolve the warehouse once and let PostgreSQL discard tracked products
    # with no available stock before loading variants, facets and collections.
    # The previous in-memory pass loaded the complete catalog and made every
    # page request pay for thousands of out-of-stock products.
    fulfillment_warehouse = await _resolve_storefront_fulfillment_warehouse(db, storefront)

    selected_collections = _parse_multi_query_param(collection)
    if selected_collections and not preview_token:
        # Automated collection membership changes must be visible immediately
        # after the admin saves its rules; do not serve an old edge response.
        response.headers["Cache-Control"] = "private, no-store"
    selected_categories = _parse_multi_query_param(category)
    selected_category_ids = await _resolve_public_category_ids(db, storefront, selected_categories)
    selected_brands = [_normalize_catalog_text(item) for item in _parse_multi_query_param(brand)]
    selected_types = [item.upper() for item in _parse_multi_query_param(type)]
    selected_sizes = [item.lower() for item in _parse_multi_query_param(size)]
    selected_colors = [item.lower() for item in _parse_multi_query_param(color)]
    requested_product_ids = _parse_uuid_query_list(product_ids)
    normalized_search = _normalize_catalog_text((q or "").strip())
    normalized_sort = _normalize_catalog_sort(sort)
    current_page = max(1, page)
    safe_page_size = max(1, min(page_size, 48))

    simple_catalog_request = (
        not include_facets
        and not requested_product_ids
        and not selected_collections
        and not selected_categories
        and not selected_brands
        and not normalized_search
        and not selected_types
        and not selected_sizes
        and not selected_colors
        and min_price is None
        and max_price is None
        and normalized_sort in {"latest", "oldest"}
    )
    if simple_catalog_request:
        return await _read_simple_public_catalog(
            db,
            storefront,
            fulfillment_warehouse,
            page=current_page,
            page_size=safe_page_size,
            sort=normalized_sort,
        )

    # Facets are useful for the first render, but recalculating them for every
    # infinite-scroll page adds several full-catalog passes. A continuation
    # request only needs products and pagination metadata.
    load_collection_metadata = include_facets or bool(selected_collections)
    if load_collection_metadata:
        collections_result = await db.execute(
            select(StoreCollection).where(
                StoreCollection.storefront_id == storefront_id,
                StoreCollection.is_active == True,
                StoreCollection.is_visible == True,
            ).order_by(StoreCollection.sort_order.asc(), StoreCollection.name.asc())
        )
        collections = collections_result.scalars().all()
    else:
        collections = []
    collection_name_map = {item.slug: item.name for item in collections}

    published_query = build_public_catalog_query(
        storefront_id=storefront_id,
        warehouse_id=fulfillment_warehouse.id,
        category_filter_selected=bool(selected_categories),
        category_ids=selected_category_ids,
        product_types=selected_types,
        brand_names=selected_brands,
        published_product_ids=requested_product_ids,
        collection_slugs=selected_collections if not include_facets else (),
        include_facets=include_facets,
        normalized_search=normalized_search,
    )
    published_result = await db.execute(published_query)
    published_rows = published_result.all()
    published_products, products_by_id = await attach_public_catalog_relations(db, published_rows)
    product_ids = list(products_by_id)
    pricing_context = await load_price_list_context(db, storefront.price_list_id, product_ids)
    pricing_by_product = {
        product_id: resolve_product_pricing(pricing_context, product)
        for product_id, product in products_by_id.items()
    }
    promotion_context = await load_storefront_promotion_context(
        db,
        storefront_id,
        [published_product.id for published_product in published_products],
    )

    product_collection_map: dict[uuid.UUID, list[str]] = {}
    published_ids = [item.id for item in published_products]
    if published_ids and load_collection_metadata:
        collection_links_result = await db.execute(
            select(StoreCollectionProduct.published_product_id, StoreCollection.slug)
            .join(StoreCollection, StoreCollection.id == StoreCollectionProduct.collection_id)
            .where(
                StoreCollectionProduct.published_product_id.in_(published_ids),
                StoreCollectionProduct.is_active == True,
                StoreCollection.storefront_id == storefront_id,
                StoreCollection.is_active == True,
                StoreCollection.is_visible == True,
            )
        )
        for published_product_id, collection_slug in collection_links_result.all():
            slugs = product_collection_map.setdefault(published_product_id, [])
            if collection_slug not in slugs:
                slugs.append(collection_slug)
    for published_product in published_products:
        product_collection_map.setdefault(published_product.id, [])

    # These values are reused by the result filter, price sorting and every
    # facet count. Computing them once avoids walking every variant repeatedly
    # (the old code recalculated them up to seven times per product).
    product_contexts = build_catalog_product_contexts(
        published_products,
        product_collection_map,
        pricing_by_product,
        promotion_context.by_published_product,
        has_search=bool(normalized_search),
        extract_variant_facets=_extract_variant_facets,
        normalize_text=_normalize_catalog_text,
        starting_price=_public_product_starting_price,
    )

    # Availability is a storefront rule, not a manual publishing action. A
    # product remains manually published, but it is omitted while its
    # fulfillment stock is zero and automatically appears again after a
    # positive inventory sync or a released reservation.
    catalog_stock_map = await _get_storefront_stock_map(
        db,
        storefront,
        [item.product_id for item in published_products],
        warehouse=fulfillment_warehouse,
    )
    published_products, product_contexts = apply_catalog_stock_context(
        published_products,
        product_contexts,
        catalog_stock_map,
        extract_available_facets=_available_variant_facets,
    )
    for item in published_products:
        product_contexts[item.id]["unit_price"] = _public_product_starting_price(
            item, item.product, pricing_by_product.get(item.product_id),
            promotion_context.by_published_product.get(item.id), catalog_stock_map,
        )

    filters = CatalogFilters(
        search=normalized_search, collections=selected_collections, categories=selected_categories,
        category_ids=selected_category_ids, brands=selected_brands, types=selected_types,
        sizes=selected_sizes, colors=selected_colors, min_price=min_price, max_price=max_price,
    )
    matches_filters = partial(matches_catalog_filters, product_contexts=product_contexts, filters=filters)

    filtered_products = [item for item in published_products if matches_filters(item)]
    price_facet_values = (
        [
            product_contexts[item.id]["unit_price"]
            for item in published_products
            if item.id in product_contexts and matches_filters(item, ignore_price=True)
        ]
        if include_facets
        else []
    )
    catalog_min_price = min(price_facet_values, default=0.0)
    catalog_max_price = max(price_facet_values, default=0.0)

    product_sort_key = partial(catalog_sort_key, product_contexts=product_contexts, sort=normalized_sort)

    reverse = normalized_sort in {"latest", "best-selling"}
    paginated_products, total_products, total_pages, current_page = sort_and_paginate_catalog_products(
        filtered_products,
        sort_key=product_sort_key,
        reverse=reverse,
        page=current_page,
        page_size=safe_page_size,
    )

    # Load galleries only for the current page, after filtering and sorting.
    await attach_visible_product_images(db, paginated_products)

    stock_map = catalog_stock_map

    facets = compute_catalog_facet_counts(
        published_products,
        product_contexts,
        (item.slug for item in collections),
        matches_filters,
        include_facets=include_facets,
        filters=filters,
    )
    collection_counts = facets.collection
    category_names = facets.category_names
    category_counts = facets.category
    brand_names = facets.brand_names
    brand_counts = facets.brand
    type_counts = facets.product_type
    size_counts = facets.size
    color_counts = facets.color

    facet_response = build_catalog_facet_response(
        include_facets=include_facets,
        collections=collections,
        collection_counts=collection_counts,
        category_names=category_names,
        category_counts=category_counts,
        brand_names=brand_names,
        brand_counts=brand_counts,
        type_counts=type_counts,
        size_counts=size_counts,
        color_counts=color_counts,
        selected_category_ids=selected_category_ids,
        selected_collections=selected_collections,
        selected_brands=selected_brands,
        selected_types=selected_types,
        selected_sizes=selected_sizes,
        selected_colors=selected_colors,
        slugify_text=_slugify_catalog_text,
        normalize_type=_normalize_product_type_label,
    )

    selected_collection_name = ", ".join(
        collection_name_map[slug_value]
        for slug_value in selected_collections
        if slug_value in collection_name_map
    ) or None

    return schemas.PublicCatalogResponse(
        items=[
            _serialize_public_product(
                published_product,
                published_product.product,
                stock_map,
                compact=True,
                pricing=pricing_by_product.get(published_product.product_id),
                promotion=promotion_context.by_published_product.get(published_product.id),
            )
            for published_product in paginated_products
            if published_product.product
        ],
        **facet_response,
        total_products=total_products,
        min_price=catalog_min_price,
        max_price=catalog_max_price,
        current_page=current_page,
        page_size=safe_page_size,
        total_pages=total_pages,
        selected_collection_name=selected_collection_name,
    )


@router.get("/public/{storefront_id}/products/{slug}", response_model=schemas.PublicProduct)
async def read_public_product_detail(
    storefront_id: uuid.UUID,
    slug: str,
    response: Response,
    db: AsyncSession = Depends(get_db),
    preview_token: str | None = None,
) -> Any:
    _set_public_cache_headers(response, preview_token, PUBLIC_CATALOG_CACHE_MAX_AGE)
    storefront = await _get_public_storefront_by_id(db, storefront_id, preview_token)
    published_product = await _get_public_published_product_or_404(db, storefront_id, slug, preview_token)
    stock_map = await _get_storefront_stock_map(db, storefront, [published_product.product_id])
    pricing_context = await load_price_list_context(db, storefront.price_list_id, [published_product.product_id])
    promotion_context = await load_storefront_promotion_context(db, storefront.id, [published_product.id])
    return _serialize_public_product(
        published_product,
        published_product.product,
        stock_map,
        pricing=resolve_product_pricing(pricing_context, published_product.product),
        promotion=promotion_context.by_published_product.get(published_product.id),
    )


@router.post("/public/{storefront_id}/checkout/preview", response_model=schemas.PublicCheckoutPreviewResponse)
async def preview_public_checkout(
    storefront_id: uuid.UUID,
    payload: schemas.PublicCheckoutPreviewRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    rows, subtotal = await _load_checkout_products(
        db,
        storefront_id,
        payload.items,
        payload.coupon_code,
        customer_email=payload.customer_email,
    )
    promotion_discount = sum(
        float(row.promotion_discount_amount or 0.0) * float(row.quantity)
        for row in rows
    )

    discount, shipping_result = await _resolve_public_checkout_adjustments(
        db,
        storefront,
        payload,
        subtotal,
        rows,
        customer_email=payload.customer_email,
    )
    shipping = shipping_result.shipping
    tax = _calculate_checkout_tax(storefront, subtotal, discount, shipping)
    total = max(0.0, subtotal - discount + shipping + tax)

    return schemas.PublicCheckoutPreviewResponse(
        currency=storefront.currency,
        items=rows,
        subtotal=subtotal,
        promotion_discount=promotion_discount,
        discount=discount,
        shipping=shipping,
        tax=tax,
        total=total,
        total_weight=shipping_result.total_weight,
        shipping_method_id=shipping_result.method.id if shipping_result.method else None,
        shipping_method_name=shipping_result.method.name if shipping_result.method else None,
        shipping_rule_name=shipping_result.rule.name if shipping_result.rule else None,
        shipping_quote_required=shipping_result.quote_required,
        shipping_requires_destination=shipping_result.requires_destination,
    )


@router.post("/public/{storefront_id}/checkout/orders", response_model=schemas.PublicCheckoutCreateOrderResponse)
async def create_public_checkout_order(
    storefront_id: uuid.UUID,
    payload: schemas.PublicCheckoutCreateOrderRequest,
    db: AsyncSession = Depends(get_db),
    current_account: StorefrontCustomerAccount | None = Depends(auth.get_optional_current_storefront_customer),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    if current_account and current_account.storefront_id != storefront.id:
        current_account = None
    customer_email = (payload.customer.email or "").strip().lower()
    customer_name = _normalize_checkout_text(payload.customer.full_name)
    address_line1 = _normalize_checkout_text(payload.address.line1)
    payment_provider = (payload.payment_provider or "").strip().lower()
    idempotency_key = _normalize_checkout_text(payload.idempotency_key)

    checkout_settings = storefront.checkout_settings or {}
    account_required = (
        checkout_settings.get("checkout_mode") == "required_account"
        or checkout_settings.get("allow_guest_checkout") is False
    )
    validation_error = checkout_details_error(
        customer_name=customer_name,
        customer_email=customer_email,
        address_line1=address_line1,
        payment_provider=payment_provider,
        account_required=account_required,
        account_email=current_account.email if current_account else None,
        phone_required=bool(checkout_settings.get("require_phone")),
        customer_phone=_normalize_checkout_text(payload.customer.phone),
    )
    if validation_error:
        raise HTTPException(status_code=400, detail=validation_error)

    if idempotency_key:
        existing_order = await find_idempotent_checkout_order(db, storefront.id, idempotency_key)
        if existing_order and existing_order.sale:
            return _build_checkout_order_response(
                storefront=storefront,
                sale=existing_order.sale,
                payment_provider=existing_order.payment_provider,
                payment_status=existing_order.payment_status,
            )

    gateway = await _get_enabled_gateway_for_storefront(db, storefront_id, payment_provider)
    _validate_gateway_checkout_configuration(gateway)
    rows, subtotal = await _load_checkout_products(
        db,
        storefront_id,
        payload.items,
        payload.coupon_code,
        customer_email=customer_email,
    )
    promotion_discount = sum(
        float(row.promotion_discount_amount or 0.0) * float(row.quantity)
        for row in rows
    )

    discount, shipping_result = await _resolve_public_checkout_adjustments(
        db,
        storefront,
        payload,
        subtotal,
        rows,
        customer_email=customer_email,
    )
    shipping = shipping_result.shipping
    if shipping_result.requires_destination:
        raise HTTPException(status_code=400, detail="Selecciona un departamento y una ciudad para calcular el envío")
    tax = _calculate_checkout_tax(storefront, subtotal, discount, shipping)
    total = max(0.0, subtotal - discount + shipping + tax)
    if payment_provider == "addi":
        _validate_addi_checkout_amount(storefront.currency, total)

    warehouse = await _resolve_storefront_fulfillment_warehouse(db, storefront)
    await _validate_checkout_inventory(db, warehouse.id, rows)
    sale_user = await _resolve_default_user_for_company(db, storefront.company_id)
    storefront_customer_account = current_account or await _get_storefront_customer_account_by_email(
        db, storefront, payload.customer.email
    )
    storefront_client = await _get_or_create_storefront_client(db, storefront, payload)
    if storefront_customer_account and not storefront_customer_account.client_id and storefront_client:
        storefront_customer_account.client_id = storefront_client.id
        db.add(storefront_customer_account)
    buyer_note = payload.notes if bool(checkout_settings.get("enable_order_notes", True)) else None

    sale = Sale(
        branch_id=warehouse.branch_id,
        warehouse_id=warehouse.id,
        user_id=sale_user.id,
        client_id=storefront_client.id if storefront_client else None,
        origin_channel="STOREFRONT",
        # A checkout is already a commercial order. Reserve stock immediately
        # so another customer cannot buy the same last unit while payment is
        # pending or a manual transfer is being verified.
        status=SaleStatus.DRAFT,
        payment_method=gateway.provider,
        notes=buyer_note,
        shipping_address=address_line1,
        subtotal=subtotal,
        tax=tax,
        discount=discount,
        shipping_cost=shipping,
        total=total,
        company_id=storefront.company_id,
        created_by_id=sale_user.id,
        updated_by_id=sale_user.id,
    )
    # Initialize the relationship before the first flush. Accessing an
    # unloaded async relationship after flush triggers a synchronous lazy load
    # (MissingGreenlet) while building the order.
    sale.items = [
        SaleItem(
            product_id=row.product_id,
            variant_id=row.variant_id,
            quantity=row.quantity,
            quantity_picked=0.0,
            price=row.unit_price,
            discount=0.0,
            total=row.line_subtotal,
            company_id=storefront.company_id,
            created_by_id=sale_user.id,
            updated_by_id=sale_user.id,
        )
        for row in rows
    ]
    db.add(sale)

    await db.flush()
    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(storefront.company_id),
        event_type="ORDER_CREATED",
        title="Pedido recibido",
        description=f"Pedido creado desde la tienda con {gateway.display_name}.",
        status="info",
        provider=gateway.provider,
        metadata={
            "source": "storefront",
            "storefront_id": str(storefront.id),
            "payment_provider": gateway.provider,
            "promotion_discount": promotion_discount,
            "promotions": sorted({row.promotion_name for row in rows if row.promotion_name}),
        },
    )
    shipping_quote_required = shipping_result.quote_required
    if shipping_quote_required:
        sale.status = SaleStatus.QUOTE
    elif not await _reserve_storefront_sale(db, sale):
        raise HTTPException(status_code=400, detail="El stock ya no está disponible para completar este pedido")

    storefront_order = StorefrontOrder(
            storefront_id=storefront.id,
            sale_id=sale.id,
            idempotency_key=idempotency_key,
            customer_account_id=(
                storefront_customer_account.id if storefront_customer_account else None
            ),
            customer_name=customer_name,
            customer_email=customer_email,
            customer_phone=payload.customer.phone,
            customer_document_id=payload.customer.document_id,
            shipping_line1=address_line1,
            shipping_city=_normalize_checkout_text(payload.address.city),
            shipping_state=_normalize_checkout_text(payload.address.state),
            shipping_country=_normalize_checkout_text(payload.address.country),
            shipping_postal_code=_normalize_checkout_text(payload.address.postal_code),
            shipping_state_code=_normalize_checkout_text(payload.address.state_code),
            shipping_city_code=_normalize_checkout_text(payload.address.city_code),
            shipping_method_id=shipping_result.method.id if shipping_result.method else None,
            shipping_method_name=shipping_result.method.name if shipping_result.method else None,
            shipping_rule_name=shipping_result.rule.name if shipping_result.rule else None,
            shipping_weight=shipping_result.total_weight,
            shipping_quote_required=shipping_quote_required,
            coupon_code=(payload.coupon_code or "").strip().upper() or None,
            buyer_note=buyer_note,
            payment_provider=gateway.provider,
            payment_status="shipping_quote_required" if shipping_quote_required else "pending",
            payment_pending_until=(
                None if shipping_quote_required else payment_pending_deadline(gateway.provider)
            ),
            currency=storefront.currency,
            tracking_consent_analytics=bool(payload.tracking_consent.analytics),
            tracking_consent_marketing=bool(payload.tracking_consent.marketing),
            fulfillment_warehouse_id=warehouse.id,
            company_id=storefront.company_id,
            created_by_id=sale_user.id,
            updated_by_id=sale_user.id,
    )
    sale.storefront_order = storefront_order
    db.add(storefront_order)

    code_promotion = (
        await get_storefront_promotion_by_code(
            db,
            storefront.id,
            payload.coupon_code,
            customer_email=customer_email,
        )
        if payload.coupon_code
        else None
    )
    if code_promotion:
        try:
            await consume_code_usage(db, code_promotion)
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not shipping_quote_required:
        db.add(
            Payment(
            sale_id=sale.id,
            method=gateway.provider,
            amount=total,
            reference=None,
            company_id=storefront.company_id,
            created_by_id=sale_user.id,
            updated_by_id=sale_user.id,
            )
        )

    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(storefront.company_id),
        event_type="SHIPPING_QUOTE_REQUIRED" if shipping_quote_required else "PAYMENT_PENDING",
        title="Envío pendiente de cotización" if shipping_quote_required else "Pago pendiente",
        description=(
            "La tienda debe confirmar el costo del envío antes de cobrar."
            if shipping_quote_required
            else (
                "La orden se cobrará al momento de la entrega."
                if gateway.provider == "cod"
                else f"Esperando confirmación de {gateway.display_name}."
            )
        ),
        status="quote" if shipping_quote_required else "pending",
        provider=gateway.provider,
    )

    await db.commit()
    await db.refresh(sale)
    return _build_checkout_order_response(
        storefront=storefront,
        sale=sale,
        payment_provider=gateway.provider,
        payment_status="shipping_quote_required" if shipping_quote_required else "pending",
    )


@router.post("/public/{storefront_id}/checkout/payment-intent", response_model=schemas.PublicPaymentIntentResponse)
async def create_public_payment_intent(
    storefront_id: uuid.UUID,
    payload: schemas.PublicPaymentIntentRequest,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    gateway = await _get_enabled_gateway_for_storefront(db, storefront_id, payload.provider)

    storefront_order = await lock_storefront_checkout_order_for_payment(
        db, storefront.id, payload.order_id,
    )
    if not storefront_order or not storefront_order.sale:
        raise HTTPException(status_code=404, detail="Checkout order not found")
    if storefront_order.shipping_quote_required:
        raise HTTPException(status_code=400, detail="El envío debe ser cotizado antes de iniciar el pago")
    if storefront_order.payment_provider != gateway.provider:
        raise HTTPException(status_code=400, detail="Payment provider does not match the checkout order")
    current_payment_status = (storefront_order.payment_status or "").lower()
    if current_payment_status in {"approved", "approved_partial", "approved_stock_unavailable"}:
        raise HTTPException(status_code=409, detail="This order can no longer start a payment")
    if current_payment_status in REJECTED_PAYMENT_STATUSES or storefront_order.sale.status == SaleStatus.CANCELLED:
        raise HTTPException(status_code=409, detail="This order has expired or its payment was rejected")
    quote_resume_authorized = False
    if storefront_order.quote_resume_required:
        _validate_shipping_quote_resume_token(payload.quote_resume_token, storefront_order, storefront_order.sale)
        quote_resume_authorized = True
        if not await _reserve_storefront_sale(db, storefront_order.sale):
            raise HTTPException(status_code=409, detail="No hay inventario disponible para continuar con esta cotización.")
        if current_payment_status == "quoted":
            storefront_order.payment_status = "pending"
            storefront_order.payment_pending_until = payment_pending_deadline(gateway.provider)
            db.add(storefront_order)
    elif payload.quote_resume_token:
        raise HTTPException(status_code=403, detail="El enlace de cotización ya no está habilitado.")

    # Never trust client supplied totals. The order was priced server-side from
    # published products, so it is the single source of truth for payment.
    amount = max(0.0, _safe_float(storefront_order.sale.total))
    if amount <= 0:
        raise HTTPException(status_code=400, detail="Order total must be greater than zero")
    currency = (storefront_order.currency or storefront.currency or "USD").upper()
    if gateway.provider == "addi":
        _validate_addi_checkout_amount(currency, amount)

    mode = "sandbox" if gateway.is_sandbox else "production"
    external_reference = str(storefront_order.sale_id)
    metadata = {
        "storefront_id": str(storefront.id),
        "order_id": str(storefront_order.sale_id),
        "customer_email": payload.customer_email,
        "provider": gateway.provider,
    }

    instructions = None
    checkout_url = None
    extra_config = gateway.extra_config or {}
    flow = _gateway_checkout_flow(gateway.provider, extra_config)
    provider_payload: dict[str, Any] = {}

    if gateway.provider in {"manual_transfer", "cod", "whatsapp"}:
        try:
            checkout_url, instructions = prepare_local_payment_flow(
                gateway.provider,
                extra_config,
                storefront,
                storefront_order,
                storefront_order.sale,
                gateway.display_name,
            )
        except PaymentFlowError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        if gateway.provider == "whatsapp":
            flow = "whatsapp"
    elif gateway.provider == "wompi":
        integrity_secret = (
            extra_config.get("integrity_secret")
            or gateway.secret_key_encrypted
            or extra_config.get("events_secret")
        )
        try:
            checkout_url, provider_payload = build_wompi_checkout_payload(
                currency=currency,
                amount=amount,
                external_reference=external_reference,
                public_key=gateway.public_key,
                integrity_secret=integrity_secret,
                return_url=payload.return_url,
                configured_redirect_url=extra_config.get("redirect_url"),
                frontend_url=settings.FRONTEND_URL,
                customer_email=payload.customer_email,
                customer_full_name=payload.customer_full_name,
                customer_phone=payload.customer_phone,
                shipping_address=payload.shipping_address,
            )
        except GatewayPayloadError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    elif gateway.provider == "payu":
        account_id = str(extra_config.get("account_id") or "").strip()
        api_key = gateway.secret_key_encrypted or str(extra_config.get("api_key") or "").strip()
        if not gateway.merchant_id or not account_id or not api_key:
            if not gateway.is_sandbox:
                raise HTTPException(status_code=400, detail="PayU requires merchant ID, account ID and API key")
            checkout_url, instructions = build_sandbox_checkout_fallback(
                "payu", payload.return_url, settings.FRONTEND_URL
            )
            flow = "external_redirect"
        else:
            # Keep the complete UUID in the provider reference. A shortened
            # UUID cannot be safely resolved by an asynchronous confirmation.
            checkout_url, provider_payload = build_payu_checkout_payload(
                merchant_id=str(gateway.merchant_id),
                account_id=account_id,
                api_key=api_key,
                sale_id=str(storefront_order.sale_id),
                amount=amount,
                currency=currency,
                is_sandbox=gateway.is_sandbox,
                buyer_email=storefront_order.customer_email,
                return_url=payload.return_url,
                frontend_url=settings.FRONTEND_URL,
                confirmation_url=extra_config.get("confirmation_url"),
                storefront_id=str(storefront.id),
            )
            flow = "form_redirect"
    elif gateway.provider == "mercadopago":
        access_token = gateway.secret_key_encrypted or str(extra_config.get("access_token") or "").strip()
        if not access_token:
            if not gateway.is_sandbox:
                raise HTTPException(status_code=400, detail="Mercado Pago requires an access token")
            checkout_url, instructions = build_sandbox_checkout_fallback(
                "mercadopago", payload.return_url, settings.FRONTEND_URL
            )
            flow = "external_redirect"
        else:
            preference = build_mercadopago_preference(
                sale_items=storefront_order.sale.items,
                external_reference=external_reference,
                customer_email=storefront_order.customer_email,
                currency=currency,
                return_url=payload.return_url,
                notification_url=extra_config.get("notification_url"),
                storefront_id=str(storefront.id),
            )
            try:
                checkout_url = await create_mercadopago_checkout_url(
                    preference,
                    access_token,
                    is_sandbox=gateway.is_sandbox,
                )
            except PaymentProviderError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            flow = "external_redirect"
    elif gateway.provider == "addi":
        client_id = str(gateway.public_key or "").strip()
        client_secret = str(gateway.secret_key_encrypted or "").strip()
        callback_url = str(extra_config.get("callback_url") or "").strip().replace(
            "{storefront_id}", str(storefront.id)
        )
        callback_username = str(extra_config.get("callback_username") or "").strip()
        callback_password = str(extra_config.get("callback_password") or "").strip()
        document_id = "".join(char for char in str(storefront_order.customer_document_id or "") if char.isdigit())
        phone = "".join(char for char in str(storefront_order.customer_phone or "") if char.isdigit())
        if phone.startswith("57") and len(phone) > 10:
            phone = phone[2:]
        if not client_id or not client_secret:
            if not gateway.is_sandbox:
                raise HTTPException(status_code=400, detail="Addi requires Client ID and Client secret")
            checkout_url, instructions = build_sandbox_checkout_fallback(
                "addi", payload.return_url, settings.FRONTEND_URL
            )
            flow = "external_redirect"
        elif not document_id or not phone or not callback_url or not callback_username or not callback_password:
            raise HTTPException(
                status_code=400,
                detail="Addi requiere documento CC, teléfono y configuración completa de callback para continuar",
            )
        else:
            auth_base = "https://auth.addi-staging.com" if gateway.is_sandbox else "https://auth.addi.com"
            api_base = "https://api.addi-staging.com" if gateway.is_sandbox else "https://api.addi.com"
            audience = str(extra_config.get("audience") or (
                "https://api.staging.addi.com" if gateway.is_sandbox else "https://api.addi.com"
            )).strip()
            redirection_url = payload.return_url or f"{settings.FRONTEND_URL.rstrip('/')}/checkout/success"
            application = build_addi_application_payload(
                sale_id=str(storefront_order.sale_id),
                amount=amount,
                shipping_amount=storefront_order.sale.shipping_cost,
                taxes_amount=storefront_order.sale.tax,
                currency=currency,
                sale_items=storefront_order.sale.items,
                document_id=document_id,
                phone=phone,
                customer_name=storefront_order.customer_name,
                customer_email=storefront_order.customer_email,
                shipping_line1=storefront_order.shipping_line1,
                shipping_city=storefront_order.shipping_city,
                shipping_country=storefront_order.shipping_country,
                callback_url=callback_url,
                redirection_url=redirection_url,
                logo_url=extra_config.get("logo_url"),
                safe_float=_safe_float,
            )
            try:
                checkout_url = await create_addi_checkout_url(
                    auth_url=f"{auth_base}/oauth/token",
                    application_url=f"{api_base}/v1/online-applications",
                    audience=audience,
                    client_id=client_id,
                    client_secret=client_secret,
                    application=application,
                )
            except PaymentProviderError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
            flow = "external_redirect"
    elif gateway.provider == "sistecredito":
        try:
            checkout_url, instructions = build_sistecredito_redirect(
                configured_checkout_url=extra_config.get("checkout_url"),
                is_sandbox=gateway.is_sandbox,
                provider_name=gateway.display_name,
                return_url=payload.return_url,
                frontend_url=settings.FRONTEND_URL,
                configured_instructions=extra_config.get("instructions"),
            )
        except GatewayPayloadError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
        flow = "external_redirect"

    await log_sale_event(
        db,
        sale_id=str(storefront_order.sale_id),
        company_id=str(storefront.company_id),
        event_type="PAYMENT_INTENT_CREATED",
        title="Intento de pago preparado",
        description=f"Se preparó el checkout de {gateway.display_name}.",
        status="info",
        provider=gateway.provider,
        reference=external_reference,
        metadata={"flow": flow, "mode": mode},
    )
    await db.commit()

    return schemas.PublicPaymentIntentResponse(
        provider=gateway.provider,
        flow=flow,
        mode=mode,
        amount=amount,
        currency=currency,
        external_reference=external_reference,
        checkout_url=checkout_url,
        public_key=gateway.public_key,
        merchant_id=gateway.merchant_id,
        instructions=instructions,
        purchase_tracking_token=(
            create_purchase_tracking_token(storefront.id, storefront_order.sale_id)
            if quote_resume_authorized else None
        ),
        metadata=metadata,
        provider_payload=provider_payload,
    )


@router.post("/public/{storefront_id}/checkout/purchase-receipt", response_model=schemas.PublicPurchaseReceiptResponse)
async def read_public_purchase_receipt(
    storefront_id: uuid.UUID,
    payload: schemas.PublicPurchaseReceiptRequest,
    db: AsyncSession = Depends(get_db),
) -> schemas.PublicPurchaseReceiptResponse:
    """Return only the current tracking fields for the order authorized at checkout."""
    sale_id = verify_purchase_tracking_token(payload.token, storefront_id)
    await _get_public_storefront_by_id(db, storefront_id)
    order = await db.scalar(
        select(StorefrontOrder).options(
            selectinload(StorefrontOrder.sale).selectinload(Sale.items),
        ).where(
            StorefrontOrder.storefront_id == storefront_id,
            StorefrontOrder.sale_id == sale_id,
            StorefrontOrder.is_active == True,
        )
    )
    if not order or not order.sale:
        raise HTTPException(status_code=404, detail="Pedido no disponible.")
    recovery_items = []
    if (order.payment_status or "").lower() in REJECTED_PAYMENT_STATUSES and order.sale.items:
        product_ids = {item.product_id for item in order.sale.items}
        published = (await db.scalars(
            select(PublishedProduct).where(
                PublishedProduct.storefront_id == storefront_id,
                PublishedProduct.product_id.in_(product_ids),
                PublishedProduct.is_active == True,
                PublishedProduct.is_published == True,
            )
        )).all()
        published_by_product = {item.product_id: item for item in published}
        recovery_items = [
            schemas.PublicPurchaseRecoveryItem(
                slug=published_by_product[item.product_id].slug,
                variant_id=item.variant_id,
                quantity=float(item.quantity or 1),
            )
            for item in order.sale.items if item.product_id in published_by_product
        ]
    return schemas.PublicPurchaseReceiptResponse(
        order_id=order.sale_id, status=order.payment_status,
        total=float(order.sale.total or 0), currency=order.currency,
        recovery_items=recovery_items,
        recovery_incomplete=(
            (order.payment_status or "").lower() in REJECTED_PAYMENT_STATUSES
            and len(recovery_items) != len(order.sale.items or [])
        ),
    )


@router.get("/public/{storefront_id}/checkout/payment-status", response_model=schemas.PublicPaymentStatusResponse)
async def read_public_payment_status(
    storefront_id: uuid.UUID,
    provider: str,
    transaction_id: str,
    db: AsyncSession = Depends(get_db),
) -> Any:
    storefront = await _get_public_storefront_by_id(db, storefront_id)
    gateway = await _get_enabled_gateway_for_storefront(db, storefront_id, provider)

    clean_provider = (provider or "").strip().lower()
    clean_transaction_id = (transaction_id or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,128}", clean_transaction_id):
        raise HTTPException(status_code=400, detail="Invalid transaction id")

    if clean_provider != "wompi":
        raise HTTPException(status_code=400, detail="Payment status verification is not available for this provider yet")

    mode = "sandbox" if gateway.is_sandbox else "production"
    try:
        data = await fetch_wompi_transaction(
            clean_transaction_id,
            is_sandbox=gateway.is_sandbox,
            requester=requests.get,
        )
    except PaymentProviderError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    status = str(data.get("status") or "PENDING").upper()
    external_reference = data.get("reference")
    status_message = data.get("status_message")

    storefront_order = None
    sale = None
    if external_reference:
        try:
            sale_id = uuid.UUID(str(external_reference))
            result = await db.execute(
                select(StorefrontOrder)
                .options(
                    selectinload(StorefrontOrder.sale)
                    .selectinload(Sale.items)
                    .selectinload(SaleItem.product)
                )
                .where(
                    StorefrontOrder.storefront_id == storefront.id,
                    StorefrontOrder.sale_id == sale_id,
                    StorefrontOrder.payment_provider == clean_provider,
                    StorefrontOrder.is_active == True,
                )
                .with_for_update()
            )
            storefront_order = result.scalars().first()
            sale = storefront_order.sale if storefront_order else None
        except ValueError:
            storefront_order = None

    result_status = status
    if storefront_order and sale:
        if status in {"APPROVED", "APPROVED_PARTIAL"}:
            expected_amount_in_cents = int(round(float(sale.total) * 100))
            received_amount_in_cents = data.get("amount_in_cents")
            received_currency = str(data.get("currency") or "").upper()
            try:
                amount_matches = received_amount_in_cents is not None and int(received_amount_in_cents) == expected_amount_in_cents
            except (TypeError, ValueError, OverflowError):
                amount_matches = False
            if not amount_matches:
                raise HTTPException(status_code=400, detail="Wompi transaction amount does not match the order")
            if received_currency != (storefront_order.currency or "COP").upper():
                raise HTTPException(status_code=400, detail="Wompi transaction currency does not match the order")
        applied = await _apply_gateway_payment_status(
            db, storefront_order, clean_provider, status, clean_transaction_id, source="status_api"
        )
        result_status = (storefront_order.payment_status or status).upper() if applied == "ignored" else applied.upper()
        if applied == "ignored":
            status_message = "El estado recibido requiere revisión o ya fue procesado."

    return schemas.PublicPaymentStatusResponse(
        provider=clean_provider,
        transaction_id=clean_transaction_id,
        external_reference=str(external_reference) if external_reference else None,
        status=result_status,
        status_message=status_message or f"Estado consultado en Wompi ({mode})",
        order_id=sale.id if sale else None,
        order_code=str(sale.id).split("-")[0].upper() if sale else None,
        order_total=float(sale.total or 0) if sale else None,
        order_currency=storefront_order.currency if storefront_order else None,
    )


@router.post("/public/payments/addi/webhook/{storefront_id}")
async def receive_addi_payment_callback(
    storefront_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Process Addi's Basic-auth callback and echo its body as required by Addi."""
    try:
        payload = await request.json()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid Addi callback payload") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid Addi callback payload")
    gateway = await _get_enabled_gateway_for_storefront(db, storefront_id, "addi")
    config = gateway.extra_config or {}
    if not _has_valid_basic_auth(
        request.headers.get("Authorization"),
        str(config.get("callback_username") or "").strip(),
        str(config.get("callback_password") or "").strip(),
    ):
        raise HTTPException(status_code=401, detail="Invalid Addi callback credentials")
    try:
        sale_id = uuid.UUID(str(payload.get("orderId") or ""))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Unknown Addi payment reference") from exc
    storefront_order = await _get_storefront_order_for_payment_webhook(db, storefront_id, sale_id, "addi")
    sale = storefront_order.sale
    if str(payload.get("currency") or "").upper() != (storefront_order.currency or "").upper():
        raise HTTPException(status_code=400, detail="Addi transaction currency does not match the order")
    status = str(payload.get("status") or "").upper()
    approved_amount = _safe_float(payload.get("approvedAmount"), -1)
    if status == "APPROVED" and abs(approved_amount - _safe_float(sale.total)) > 0.000001:
        raise HTTPException(status_code=400, detail="Addi approved amount does not match the order")
    status_map = {
        "APPROVED": "approved",
        "REJECTED": "rejected",
        "DECLINED": "declined",
        "ABANDONED": "expired",
        "INTERNAL_ERROR": "declined",
    }
    application_id = str(payload.get("applicationId") or payload.get("orderId"))
    await _apply_gateway_payment_status(db, storefront_order, "addi", status_map.get(status, "pending"), application_id)
    # Addi retries callbacks unless it receives the exact original JSON body.
    return payload


@router.post("/public/payments/payu/webhook/{storefront_id}")
async def receive_payu_payment_confirmation(
    storefront_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Receive and verify PayU's server-to-server form confirmation."""
    form = await request.form()
    payload = {key: value for key, value in form.items()}
    reference_sale = _safe_string(payload.get("reference_sale"))
    if not reference_sale or not reference_sale.upper().startswith("LUMEFY-"):
        raise HTTPException(status_code=400, detail="Unknown PayU payment reference")
    try:
        sale_id = uuid.UUID(reference_sale[len("LUMEFY-"):])
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Unknown PayU payment reference") from exc

    storefront_order = await _get_storefront_order_for_payment_webhook(db, storefront_id, sale_id, "payu")
    gateway = await _get_enabled_gateway_for_storefront(db, storefront_id, "payu")
    api_key = gateway.secret_key_encrypted or str((gateway.extra_config or {}).get("api_key") or "").strip()
    if not _has_valid_payu_confirmation_signature(payload, api_key):
        raise HTTPException(status_code=400, detail="Invalid PayU confirmation signature")
    if str(payload.get("merchant_id") or "") != str(gateway.merchant_id or ""):
        raise HTTPException(status_code=400, detail="PayU merchant does not match the configured gateway")

    sale = storefront_order.sale
    try:
        received_amount = Decimal(str(payload.get("value"))).quantize(Decimal("0.01"))
        expected_amount = Decimal(str(sale.total)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid PayU confirmation amount") from exc
    if received_amount != expected_amount:
        raise HTTPException(status_code=400, detail="PayU transaction amount does not match the order")
    if str(payload.get("currency") or "").upper() != (storefront_order.currency or "").upper():
        raise HTTPException(status_code=400, detail="PayU transaction currency does not match the order")

    state = str(payload.get("state_pol") or "")
    status_by_state = {"4": "approved", "5": "expired", "6": "declined"}
    status = status_by_state.get(state, "pending")
    transaction_id = _safe_string(payload.get("transaction_id")) or _safe_string(payload.get("reference_pol"))
    if not transaction_id:
        raise HTTPException(status_code=400, detail="Incomplete PayU confirmation")
    final_status = await _apply_gateway_payment_status(db, storefront_order, "payu", status, transaction_id)
    return {"received": True, "status": final_status}


@router.post("/public/payments/mercadopago/webhook/{storefront_id}")
async def receive_mercadopago_payment_event(
    storefront_id: uuid.UUID,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Receive Mercado Pago notifications and verify the payment at its API."""
    try:
        payload = await request.json()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid Mercado Pago webhook payload") from exc
    if not isinstance(payload, dict):
        raise HTTPException(status_code=400, detail="Invalid Mercado Pago webhook payload")

    gateway = await _get_enabled_gateway_for_storefront(db, storefront_id, "mercadopago")
    extra_config = gateway.extra_config or {}
    webhook_secret = str(extra_config.get("webhook_secret") or "").strip()
    if not _has_valid_mercadopago_webhook_signature(
        payload,
        request.headers.get("x-signature"),
        request.headers.get("x-request-id"),
        webhook_secret,
    ):
        raise HTTPException(status_code=400, detail="Invalid Mercado Pago webhook signature")

    data = payload.get("data") or {}
    payment_id = _safe_string(data.get("id") if isinstance(data, dict) else None)
    access_token = gateway.secret_key_encrypted or str(extra_config.get("access_token") or "").strip()
    if not payment_id or not access_token:
        raise HTTPException(status_code=400, detail="Mercado Pago webhook requires a payment ID and access token")
    response = await request_gateway(
        requests.get,
        f"https://api.mercadopago.com/v1/payments/{payment_id}",
        headers={"Authorization": f"Bearer {access_token}"},
        timeout=15,
    )
    if response.status_code >= 400:
        raise HTTPException(status_code=400, detail="Mercado Pago could not verify the payment")
    payment_data = response.json() or {}
    try:
        sale_id = uuid.UUID(str(payment_data.get("external_reference") or ""))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Unknown Mercado Pago payment reference") from exc

    storefront_order = await _get_storefront_order_for_payment_webhook(db, storefront_id, sale_id, "mercadopago")
    sale = storefront_order.sale
    try:
        received_amount = Decimal(str(payment_data.get("transaction_amount"))).quantize(Decimal("0.01"))
        expected_amount = Decimal(str(sale.total)).quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid Mercado Pago payment amount") from exc
    if received_amount != expected_amount:
        raise HTTPException(status_code=400, detail="Mercado Pago transaction amount does not match the order")
    if str(payment_data.get("currency_id") or "").upper() != (storefront_order.currency or "").upper():
        raise HTTPException(status_code=400, detail="Mercado Pago transaction currency does not match the order")

    provider_status = str(payment_data.get("status") or "").lower()
    status_map = {
        "approved": "approved",
        "rejected": "rejected",
        "cancelled": "cancelled",
        "refunded": "cancelled",
        "charged_back": "cancelled",
    }
    final_status = await _apply_gateway_payment_status(
        db,
        storefront_order,
        "mercadopago",
        status_map.get(provider_status, "pending"),
        str(payment_data.get("id") or payment_id),
    )
    return {"received": True, "status": final_status}


@router.post("/public/payments/wompi/webhook")
async def receive_wompi_payment_event(
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> Any:
    """Accept signed Wompi transaction events independently of browser redirects."""
    try:
        event = await request.json()
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Invalid Wompi event payload") from exc
    if not isinstance(event, dict) or event.get("event") != "transaction.updated":
        return {"received": True, "ignored": True}

    transaction = ((event.get("data") or {}).get("transaction") or {})
    if not isinstance(transaction, dict):
        raise HTTPException(status_code=400, detail="Invalid Wompi transaction event")
    try:
        sale_id = uuid.UUID(str(transaction.get("reference") or ""))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="Unknown Wompi payment reference") from exc

    storefront_order = await db.scalar(
        select(StorefrontOrder)
        .options(
            selectinload(StorefrontOrder.sale).selectinload(Sale.items).selectinload(SaleItem.product),
            selectinload(StorefrontOrder.storefront),
        )
        .where(StorefrontOrder.sale_id == sale_id, StorefrontOrder.is_active == True)
        .with_for_update()
    )
    if not storefront_order or not storefront_order.sale or not storefront_order.storefront:
        raise HTTPException(status_code=404, detail="Checkout order not found")
    if storefront_order.payment_provider != "wompi":
        raise HTTPException(status_code=400, detail="Payment provider does not match the checkout order")

    gateway = await _get_enabled_gateway_for_storefront(db, storefront_order.storefront_id, "wompi")
    events_secret = (gateway.extra_config or {}).get("events_secret")
    header_checksum = request.headers.get("X-Event-Checksum")
    if not _has_valid_wompi_event_signature(event, events_secret, header_checksum):
        raise HTTPException(status_code=400, detail="Invalid Wompi event signature")

    status = str(transaction.get("status") or "").upper()
    transaction_id = str(transaction.get("id") or "").strip()
    if not status or not transaction_id:
        raise HTTPException(status_code=400, detail="Incomplete Wompi transaction event")

    sale = storefront_order.sale
    existing_status = (storefront_order.payment_status or "").lower()
    await log_sale_event(
        db,
        sale_id=str(sale.id),
        company_id=str(sale.company_id),
        event_type="PAYMENT_WEBHOOK_RECEIVED",
        title="Webhook de pago recibido",
        description=f"Wompi notificó el estado {status}.",
        status="info",
        provider="wompi",
        reference=transaction_id,
        metadata={"provider_status": status},
    )
    received_status = status.lower()
    if should_ignore_payment_status_update(existing_status, received_status):
        ignored_details = describe_ignored_payment_status_update(
            existing_status, received_status, provider_label="Wompi"
        )
        await log_sale_event(
            db,
            sale_id=str(sale.id),
            company_id=str(sale.company_id),
            event_type="PAYMENT_STATUS_IGNORED",
            title=ignored_details["title"],
            description=ignored_details["description"],
            status="warning",
            provider="wompi",
            reference=transaction_id,
            metadata={"current": existing_status, "received": received_status, "source": "webhook"},
        )
        await db.commit()
        return {"received": True, "ignored": True}

    if status in {"APPROVED", "APPROVED_PARTIAL"}:
        expected_amount = int(round(float(sale.total) * 100))
        if int(transaction.get("amount_in_cents") or -1) != expected_amount:
            raise HTTPException(status_code=400, detail="Wompi transaction amount does not match the order")
        if str(transaction.get("currency") or "").upper() != (storefront_order.currency or "COP").upper():
            raise HTTPException(status_code=400, detail="Wompi transaction currency does not match the order")

    payment = await db.scalar(select(Payment).where(
        Payment.sale_id == sale.id,
        Payment.method == "wompi",
        Payment.is_active == True,
    ))
    if payment:
        payment.reference = transaction_id
        db.add(payment)
    storefront_order.payment_status = status.lower()
    db.add(storefront_order)

    if status in {"APPROVED", "APPROVED_PARTIAL"}:
        if not await _reserve_storefront_sale(db, sale):
            storefront_order.payment_status = "approved_stock_unavailable"
    elif status in {"DECLINED", "ERROR", "VOIDED"} and sale.status in {
        SaleStatus.DRAFT,
        SaleStatus.QUOTE,
        SaleStatus.CONFIRMED,
    }:
        await _cancel_storefront_sale_and_release_reservation(db, sale)
    final_status = (storefront_order.payment_status or status).lower()
    if existing_status != final_status:
        await log_sale_event(
            db,
            sale_id=str(sale.id),
            company_id=str(sale.company_id),
            event_type="PAYMENT_STATUS_UPDATED",
            title="Estado de pago actualizado",
            description=f"El pago quedó en estado {final_status.upper()}.",
            status="success" if final_status in {"approved", "approved_partial"} else "warning" if final_status in {"declined", "error", "voided"} else "pending",
            provider="wompi",
            reference=transaction_id,
            metadata={"from": existing_status or "none", "to": final_status},
        )
    if existing_status not in {"approved", "approved_partial", "approved_stock_unavailable"} and final_status in {
        "approved",
        "approved_partial",
        "approved_stock_unavailable",
    }:
        enqueue_storefront_purchase_tracking(
            db,
            storefront_order,
            sale,
            source="wompi_webhook",
            transaction_id=transaction_id,
        )
    db.add(sale)
    await db.commit()
    return {"received": True}
