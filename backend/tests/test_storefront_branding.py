from types import SimpleNamespace

from app.services.storefront_branding import serialize_public_branding


def test_public_branding_prefers_nested_values_and_uses_company_defaults():
    storefront = SimpleNamespace(
        name="Tienda",
        theme_settings={
            "logo_url": "legacy-logo",
            "branding": {
                "logo_url": "  brand-logo  ",
                "social_links": {"instagram": "@tienda"},
                "promo_banners": [
                    {"title": "Oferta", "subtitle": 42},
                    {"title": "  "},
                    "invalid",
                ],
            },
            "facebook": "legacy-facebook",
        },
    )
    company = SimpleNamespace(
        logo_url="company-logo", phone="+1", email="hola@example.test",
        address="Calle 1", website="https://example.test",
    )

    result = serialize_public_branding(storefront, company)

    assert result.logo_url == "brand-logo"
    assert result.support_phone == "+1"
    assert result.support_email == "hola@example.test"
    assert result.support_address == "Calle 1"
    assert result.website == "https://example.test"
    assert result.footer_text == "Tienda. Todos los derechos reservados."
    assert result.social_links == {
        "facebook": "legacy-facebook", "twitter": None,
        "instagram": "@tienda", "linkedin": None,
    }
    assert result.promo_banners == [{
        "id": "promo-1", "title": "Oferta", "subtitle": "42", "description": None,
        "cta_label": "Buy Now", "cta_href": "#", "image_url": None,
        "background_color": None, "accent_color": None,
    }]


def test_public_branding_handles_invalid_theme_and_missing_company():
    result = serialize_public_branding(SimpleNamespace(name="Luz", theme_settings=[]), None)

    assert result.logo_url is None
    assert result.social_links == {
        "facebook": None, "twitter": None, "instagram": None, "linkedin": None,
    }
    assert result.promo_banners == []
    assert result.footer_text == "Luz. Todos los derechos reservados."
