"""Build the public branding payload for a storefront."""

from __future__ import annotations

from typing import Any

from app.schemas import storefront as schemas
from app.services.storefront_webhook_signatures import _safe_string


def _pick_first(*values: Any) -> Any:
    for value in values:
        if isinstance(value, str):
            text = value.strip()
            if text:
                return text
        elif value is not None:
            return value
    return None


def _theme_dict(storefront: Any) -> dict:
    return storefront.theme_settings if isinstance(storefront.theme_settings, dict) else {}


def _branding_dict(storefront: Any) -> dict:
    branding = _theme_dict(storefront).get("branding")
    return branding if isinstance(branding, dict) else {}


def _social_links_payload(storefront: Any) -> dict:
    theme_settings = _theme_dict(storefront)
    branding = _branding_dict(storefront)
    social_links = branding.get("social_links")
    if not isinstance(social_links, dict):
        social_links = theme_settings.get("social_links")
    if not isinstance(social_links, dict):
        social_links = {}
    return {
        key: _pick_first(social_links.get(key), branding.get(key), theme_settings.get(key))
        for key in ("facebook", "twitter", "instagram", "linkedin")
    }


def _promo_banners_payload(storefront: Any) -> list[dict]:
    theme_settings = _theme_dict(storefront)
    branding = _branding_dict(storefront)
    banners = branding.get("promo_banners")
    if not isinstance(banners, list):
        banners = theme_settings.get("promo_banners")
    if not isinstance(banners, list):
        return []
    payload = []
    for index, banner in enumerate(banners):
        if not isinstance(banner, dict):
            continue
        title = _safe_string(banner.get("title"))
        if not title:
            continue
        payload.append({
            "id": _safe_string(banner.get("id")) or f"promo-{index + 1}",
            "title": title,
            "subtitle": _safe_string(banner.get("subtitle")),
            "description": _safe_string(banner.get("description")),
            "cta_label": _safe_string(banner.get("cta_label")) or "Buy Now",
            "cta_href": _safe_string(banner.get("cta_href")) or "#",
            "image_url": _safe_string(banner.get("image_url")),
            "background_color": _safe_string(banner.get("background_color")),
            "accent_color": _safe_string(banner.get("accent_color")),
        })
    return payload


def serialize_public_branding(storefront: Any, company: Any | None) -> schemas.PublicStorefrontBranding:
    theme_settings = _theme_dict(storefront)
    branding = _branding_dict(storefront)
    return schemas.PublicStorefrontBranding(
        logo_url=_pick_first(branding.get("logo_url"), theme_settings.get("logo_url"), company.logo_url if company else None),
        support_phone=_pick_first(branding.get("support_phone"), theme_settings.get("support_phone"), company.phone if company else None),
        support_email=_pick_first(branding.get("support_email"), theme_settings.get("support_email"), company.email if company else None),
        support_address=_pick_first(branding.get("support_address"), theme_settings.get("support_address"), company.address if company else None),
        website=_pick_first(branding.get("website"), theme_settings.get("website"), company.website if company else None),
        footer_text=_pick_first(branding.get("footer_text"), theme_settings.get("footer_text"), f"{storefront.name}. Todos los derechos reservados."),
        social_links=_social_links_payload(storefront),
        promo_banners=_promo_banners_payload(storefront),
    )
