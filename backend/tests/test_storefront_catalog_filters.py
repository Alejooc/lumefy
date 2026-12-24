"""Public catalog filtering also drives disjunctive facet counts."""
from dataclasses import replace
from types import SimpleNamespace

import pytest

from app.services.storefront_catalog_filters import CatalogFilters, catalog_sort_key, matches_catalog_filters


@pytest.fixture
def catalog():
    item = SimpleNamespace(id="p", created_at=10, is_featured=True, sort_order=2)
    contexts = {"p": {
        "collections": ["summer"], "available_sizes": ["M"], "available_colors": ["Rojo"],
        "available_variant_facets": [(["M"], ["Rojo"])],
        "category_id": "cat", "brand_normalized": "marca", "product_type": "GOODS",
        "search_values": ["camisa"], "variant_search_values": ["rojo"], "unit_price": 20,
    }}
    filters = CatalogFilters(search="camisa", collections=["summer"], categories=["ropa"],
                             category_ids={"cat"}, brands=["marca"], types=["GOODS"],
                             sizes=["m"], colors=["rojo"], min_price=10, max_price=25)
    return item, contexts, filters


@pytest.mark.parametrize(("field", "value", "ignored"), [
    ("collections", ["winter"], "ignore_collection"),
    ("category_ids", {"other"}, "ignore_category"),
    ("brands", ["other"], "ignore_brand"),
    ("types", ["OTHER"], "ignore_type"),
    ("sizes", ["xl"], "ignore_size"),
    ("colors", ["azul"], "ignore_color"),
    ("min_price", 21, "ignore_price"),
    ("max_price", 19, "ignore_price"),
])
def test_facet_filters_can_exclude_their_own_dimension(catalog, field, value, ignored):
    item, contexts, filters = catalog
    assert matches_catalog_filters(item, product_contexts=contexts, filters=filters)
    changed = replace(filters, **{field: value})
    assert not matches_catalog_filters(item, product_contexts=contexts, filters=changed)
    assert matches_catalog_filters(item, product_contexts=contexts, filters=changed, **{ignored: True})


def test_search_stock_facets_and_sort(catalog):
    item, contexts, filters = catalog
    assert not matches_catalog_filters(item, product_contexts={}, filters=filters)
    assert not matches_catalog_filters(item, product_contexts=contexts, filters=replace(filters, search="azul"))
    assert catalog_sort_key(item, product_contexts=contexts, sort="price-low") == (20, 10)
    assert catalog_sort_key(item, product_contexts=contexts, sort="price-high") == (-20, 10)
    assert catalog_sort_key(item, product_contexts=contexts, sort="best-selling") == (1, 2, 10)


def test_color_and_size_must_belong_to_the_same_available_variant(catalog):
    item, contexts, filters = catalog
    contexts["p"].update(available_sizes=["M", "XL"], available_colors=["Rojo", "Azul"],
                         available_variant_facets=[(["M"], ["Rojo"]), (["XL"], ["Azul"])])
    assert matches_catalog_filters(item, product_contexts=contexts, filters=filters)
    assert not matches_catalog_filters(item, product_contexts=contexts, filters=replace(filters, sizes=["xl"]))
