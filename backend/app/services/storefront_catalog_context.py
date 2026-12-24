"""Build the derived per-product context used by public catalog filtering."""
from __future__ import annotations

from collections.abc import Callable, Iterable, Mapping
from typing import Any
from app.services.storefront_variant_facets import available_catalog_variants, _extract_variant_facets


def build_catalog_product_contexts(
    published_products: Iterable[Any],
    collection_map: Mapping[Any, list[str]],
    pricing_by_product: Mapping[Any, Any],
    promotion_by_published_product: Mapping[Any, Any],
    *,
    has_search: bool,
    extract_variant_facets: Callable[[list[Any]], tuple[list[str], list[str]]],
    normalize_text: Callable[[str | None], str],
    starting_price: Callable[[Any, Any, Any, Any], float],
) -> dict[Any, dict[str, Any]]:
    """Precompute values shared by catalog filters, sorting and facet counts."""
    contexts: dict[Any, dict[str, Any]] = {}
    for published in published_products:
        product = published.product
        if not product:
            continue
        variants = product.variants or []
        sizes, colors = extract_variant_facets(variants)
        brand_name = (product.brand.name if getattr(product, "brand", None) else "") or ""
        category_name = product.category.name if getattr(product, "category", None) else ""
        variant_search_values = tuple(
            normalize_text(value)
            for variant in variants
            for value in (variant.name, variant.sku, variant.barcode)
            if value
        )
        contexts[published.id] = {
            "product": product,
            "collections": collection_map.get(published.id, []),
            "sizes": sizes,
            "colors": colors,
            "category_id": product.category_id,
            "category_name": category_name,
            "brand_name": brand_name,
            "brand_normalized": normalize_text(brand_name),
            "product_type": (product.product_type or "").upper(),
            "unit_price": starting_price(
                published,
                product,
                pricing_by_product.get(product.id),
                promotion_by_published_product.get(published.id),
            ),
            "search_values": (
                normalize_text(product.name),
                normalize_text(published.custom_title),
                normalize_text(published.slug),
                normalize_text(product.description if has_search else ""),
                normalize_text(published.custom_description if has_search else ""),
                normalize_text(brand_name),
                normalize_text(category_name),
            ),
            "variant_search_values": variant_search_values,
        }
    return contexts


def apply_catalog_stock_context(
    published_products: list[Any],
    product_contexts: dict[Any, dict[str, Any]],
    stock_map: Mapping[tuple[Any, Any], float],
    *,
    extract_available_facets: Callable[[Any, Mapping[Any, float], float], tuple[list[str], list[str]]],
) -> tuple[list[Any], dict[Any, dict[str, Any]]]:
    """Filter unsellable products and derive per-product, per-variant stock facets."""
    available_product_ids = {
        product_id for (product_id, _variant_id), quantity in stock_map.items() if quantity > 0
    }
    visible_products = [
        item for item in published_products
        if item.product is not None and (
            not item.product.track_inventory or item.product_id in available_product_ids
        )
    ]
    visible_ids = {item.id for item in visible_products}
    visible_contexts = {
        published_id: context
        for published_id, context in product_contexts.items()
        if published_id in visible_ids
    }

    variant_stock_by_product: dict[Any, dict[Any, float]] = {}
    product_stock_by_product: dict[Any, float] = {}
    for (product_id, variant_id), quantity in stock_map.items():
        if variant_id is None:
            product_stock_by_product[product_id] = quantity
        else:
            variant_stock_by_product.setdefault(product_id, {})[variant_id] = quantity

    for context in visible_contexts.values():
        product = context["product"]
        sizes, colors = extract_available_facets(
            product,
            variant_stock_by_product.get(product.id, {}),
            product_stock_by_product.get(product.id, 0.0),
        )
        context["available_sizes"] = sizes
        context["available_colors"] = colors
        variants = available_catalog_variants(product, variant_stock_by_product.get(product.id, {}), product_stock_by_product.get(product.id, 0.0))
        context["available_variant_facets"] = [_extract_variant_facets([variant]) for variant in variants]
    return visible_products, visible_contexts


def sort_and_paginate_catalog_products(
    products: list[Any],
    *,
    sort_key: Callable[[Any], Any],
    reverse: bool,
    page: int,
    page_size: int,
) -> tuple[list[Any], int, int, int]:
    """Sort matching catalog rows and return page rows and pagination metadata."""
    products.sort(key=sort_key, reverse=reverse)
    total = len(products)
    total_pages = max(1, (total + page_size - 1) // page_size)
    current_page = min(max(1, page), total_pages)
    start = (current_page - 1) * page_size
    return products[start : start + page_size], total, total_pages, current_page
