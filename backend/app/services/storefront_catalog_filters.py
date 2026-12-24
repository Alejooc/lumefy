"""Filtering and ordering for public catalog results and facet counts."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any
from app.models.storefront import PublishedProduct


@dataclass(frozen=True)
class CatalogFilters:
    search: str
    collections: list[str]
    categories: list[str]
    category_ids: set
    brands: list[str]
    types: list[str]
    sizes: list[str]
    colors: list[str]
    min_price: float | None
    max_price: float | None


def matches_catalog_filters(
    published_product: PublishedProduct,
    *,
    product_contexts: dict,
    filters: CatalogFilters,
    ignore_collection: bool = False,
    ignore_category: bool = False,
    ignore_brand: bool = False,
    ignore_type: bool = False,
    ignore_size: bool = False,
    ignore_color: bool = False,
    ignore_price: bool = False,
) -> bool:
    context = product_contexts.get(published_product.id)
    if not context:
        return False
    product_collections = context["collections"]
    sizes_list = context["available_sizes"]
    colors_list = context["available_colors"]
    category_id = context["category_id"]
    matches_search = (
        not filters.search
        or any(
            filters.search in value
            for value in context["search_values"] + context["variant_search_values"]
        )
    )
    matches_collection = (
        ignore_collection
        or not filters.collections
        or any(slug in product_collections for slug in filters.collections)
    )
    matches_type = (
        ignore_type
        or not filters.types
        or context["product_type"] in filters.types
    )
    matches_category = ignore_category or not filters.categories or category_id in filters.category_ids
    matches_brand = (
        ignore_brand
        or not filters.brands
        or context["brand_normalized"] in filters.brands
    )
    matches_size = (
        ignore_size
        or not filters.sizes
        or any(item.lower() in filters.sizes for item in sizes_list)
    )
    matches_color = (
        ignore_color
        or not filters.colors
        or any(item.lower() in filters.colors for item in colors_list)
    )
    matches_variant = True
    if not ignore_size and not ignore_color and filters.sizes and filters.colors:
        matches_variant = any(
            any(size.lower() in filters.sizes for size in sizes)
            and any(color.lower() in filters.colors for color in colors)
            for sizes, colors in context.get("available_variant_facets", [])
        )
    unit_price = context["unit_price"]
    matches_min = ignore_price or filters.min_price is None or unit_price >= float(filters.min_price)
    matches_max = ignore_price or filters.max_price is None or unit_price <= float(filters.max_price)
    return (
        matches_search
        and matches_collection
        and matches_category
        and matches_brand
        and matches_type
        and matches_size
        and matches_color
        and matches_variant
        and matches_min
        and matches_max
    )


def catalog_sort_key(item: PublishedProduct, *, product_contexts: dict, sort: str) -> Any:
    context = product_contexts.get(item.id)
    unit_price = context["unit_price"] if context else 0.0
    if sort == "best-selling":
        return (int(bool(item.is_featured)), item.sort_order or 0, item.created_at)
    if sort == "price-low":
        return (unit_price, item.created_at)
    if sort == "price-high":
        return (-unit_price, item.created_at)
    if sort == "oldest":
        return (item.created_at,)
    return (item.created_at,)
