from types import SimpleNamespace

from app.services.storefront_catalog_facet_response import build_catalog_facet_response


def test_catalog_facet_response_sorts_values_and_keeps_selected_empty_facets():
    result = build_catalog_facet_response(
        include_facets=True,
        collections=[SimpleNamespace(name="Verano", slug="verano")],
        collection_counts={"verano": 2},
        category_names={"b": "Zapatos", "a": "Ropa", "empty": "Sin productos"},
        category_counts={"a": 3, "b": 1},
        brand_names={"brand": "Marca"}, brand_counts={"brand": 1},
        type_counts={"GOODS": 4}, size_counts={"M": 2}, color_counts={"Rojo": 2},
        selected_category_ids={"empty"}, selected_collections=["verano"],
        selected_brands=["brand"], selected_types=["GOODS"], selected_sizes=["m"],
        selected_colors=["rojo"], slugify_text=lambda value: value.lower().replace(" ", "-"),
        normalize_type=lambda value: value.title(),
    )
    assert [item.name for item in result["categories"]] == ["Ropa", "Sin productos", "Zapatos"]
    assert result["categories"][1].is_refined and result["categories"][1].products == 0
    assert result["collections"][0].is_refined
    assert result["brands"][0].is_refined and result["product_types"][0].name == "Goods"
    assert result["sizes"][0].is_refined and result["colors"][0].is_refined


def test_catalog_facet_response_skips_all_options_when_not_requested():
    result = build_catalog_facet_response(
        include_facets=False, collections=[], collection_counts={}, category_names={}, category_counts={},
        brand_names={}, brand_counts={}, type_counts={}, size_counts={}, color_counts={},
        selected_category_ids=set(), selected_collections=[], selected_brands=[], selected_types=[],
        selected_sizes=[], selected_colors=[], slugify_text=str, normalize_type=str,
    )
    assert result == {key: [] for key in ("categories", "collections", "brands", "product_types", "sizes", "colors")}
