import uuid

from app.services.storefront_catalog_query import (
    normalize_catalog_sort,
    normalize_catalog_text,
    normalize_product_type_label,
    parse_multi_query_param,
    parse_uuid_query_list,
    slugify_catalog_text,
)


def test_catalog_text_normalization_and_slug_are_accent_insensitive():
    assert normalize_catalog_text("  Camiseta Ázul ") == "  camiseta azul "
    assert slugify_catalog_text("  Camiseta Ázul / Niño ") == "camiseta-azul-nino"
    assert slugify_catalog_text(None) == ""


def test_catalog_sort_and_product_type_labels_keep_public_fallbacks():
    assert normalize_catalog_sort(" PRICE-HIGH ") == "price-high"
    assert normalize_catalog_sort("random") == "latest"
    assert normalize_product_type_label("home_decor") == "Home Decor"
    assert normalize_product_type_label(None) == "Otro"


def test_query_lists_trim_skip_empty_dedupe_and_limit_uuids():
    first, second = uuid.uuid4(), uuid.uuid4()
    assert parse_multi_query_param(" first, ,second, ") == ["first", "second"]
    assert parse_uuid_query_list(f"bad,{first},{first},{second}", limit=1) == [first]
    assert parse_uuid_query_list(f"{first},{second}") == [first, second]
