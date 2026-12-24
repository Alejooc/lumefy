from types import SimpleNamespace
from uuid import uuid4

from app.services.storefront_catalog_context import (
    apply_catalog_stock_context,
    build_catalog_product_contexts,
)


def test_catalog_context_precomputes_filter_sort_and_search_values():
    product_id, published_id = uuid4(), uuid4()
    product = SimpleNamespace(
        id=product_id, name="Camiseta", description="Tela suave", category_id="cat",
        brand_id="brand", product_type="storable", variants=[
            SimpleNamespace(name="Roja M", sku="R-M", barcode="123")
        ], category=SimpleNamespace(name="Ropa"), brand=SimpleNamespace(name="Marca"),
    )
    published = SimpleNamespace(
        id=published_id, product=product, custom_title="Camiseta roja",
        custom_description="Detalle", slug="camiseta-roja",
    )
    contexts = build_catalog_product_contexts(
        [published], {published_id: ["verano"]}, {product_id: "prices"},
        {published_id: "promotion"}, has_search=True,
        extract_variant_facets=lambda variants: (["M"], ["Rojo"]),
        normalize_text=lambda value: (value or "").lower(),
        starting_price=lambda pub, prod, pricing, promotion: 42,
    )
    context = contexts[published_id]
    assert context["collections"] == ["verano"]
    assert context["sizes"] == ["M"] and context["colors"] == ["Rojo"]
    assert context["category_id"] == "cat" and context["category_name"] == "Ropa"
    assert context["brand_normalized"] == "marca" and context["product_type"] == "STORABLE"
    assert context["unit_price"] == 42
    assert context["search_values"] == (
        "camiseta", "camiseta roja", "camiseta-roja", "tela suave", "detalle", "marca", "ropa"
    )
    assert context["variant_search_values"] == ("roja m", "r-m", "123")


def test_catalog_context_skips_missing_product_and_omits_unneeded_descriptions():
    product_id, published_id = uuid4(), uuid4()
    product = SimpleNamespace(
        id=product_id, name="Item", description="private long text", category_id=None,
        product_type=None, variants=[], category=None, brand=None,
    )
    rows = [SimpleNamespace(id=uuid4(), product=None), SimpleNamespace(
        id=published_id, product=product, custom_title=None,
        custom_description="also long", slug="item",
    )]
    contexts = build_catalog_product_contexts(
        rows, {}, {}, {}, has_search=False,
        extract_variant_facets=lambda variants: ([], []),
        normalize_text=lambda value: (value or "").casefold(),
        starting_price=lambda *args: 10,
    )
    assert list(contexts) == [published_id]
    assert contexts[published_id]["search_values"] == ("item", "", "item", "", "", "", "")
    assert contexts[published_id]["product_type"] == ""


def test_available_stock_filters_products_and_builds_variant_facets():
    tracked_id, untracked_id, no_stock_id = uuid4(), uuid4(), uuid4()
    tracked_variant, empty_variant = uuid4(), uuid4()
    tracked = SimpleNamespace(id=tracked_id, track_inventory=True)
    untracked = SimpleNamespace(id=untracked_id, track_inventory=False)
    no_stock = SimpleNamespace(id=no_stock_id, track_inventory=True)
    rows = [
        SimpleNamespace(id="tracked", product_id=tracked_id, product=tracked),
        SimpleNamespace(id="untracked", product_id=untracked_id, product=untracked),
        SimpleNamespace(id="empty", product_id=no_stock_id, product=no_stock),
    ]
    contexts = {
        "tracked": {"product": tracked},
        "untracked": {"product": untracked},
        "empty": {"product": no_stock},
    }
    stock = {
        (tracked_id, tracked_variant): 2,
        (tracked_id, empty_variant): 0,
        (no_stock_id, None): 0,
    }
    calls = []

    def available_facets(product, variant_stock, product_stock):
        calls.append((product.id, variant_stock.copy(), product_stock))
        return (["M"] if any(variant_stock.values()) else [], ["Azul"] if any(variant_stock.values()) else [])

    visible, visible_contexts = apply_catalog_stock_context(
        rows, contexts, stock, extract_available_facets=available_facets,
    )

    assert [item.id for item in visible] == ["tracked", "untracked"]
    assert set(visible_contexts) == {"tracked", "untracked"}
    assert visible_contexts["tracked"]["available_sizes"] == ["M"]
    assert visible_contexts["tracked"]["available_colors"] == ["Azul"]
    assert calls[0] == (tracked_id, {tracked_variant: 2, empty_variant: 0}, 0.0)


def test_untracked_product_stays_visible_and_empty_context_skips_facets():
    product = SimpleNamespace(id=uuid4(), track_inventory=False)
    row = SimpleNamespace(id="untracked", product_id=product.id, product=product)
    contexts = {"untracked": {"product": product}}

    visible, visible_contexts = apply_catalog_stock_context(
        [row], contexts, {}, extract_available_facets=lambda *args: ([], []),
    )
    empty = apply_catalog_stock_context([], {}, {}, extract_available_facets=lambda *args: ([], []))

    assert visible == [row] and visible_contexts == {"untracked": {"product": product, "available_sizes": [], "available_colors": [], "available_variant_facets": []}}
    assert empty == ([], {})
