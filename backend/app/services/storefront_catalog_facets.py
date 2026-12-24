"""Facet counts for the public catalog, independent from response schemas."""

from dataclasses import dataclass, field
from typing import Any, Callable, Iterable
import uuid


@dataclass
class CatalogFacetCounts:
    collection: dict[str, int] = field(default_factory=dict)
    category_names: dict[uuid.UUID, str] = field(default_factory=dict)
    category: dict[str, int] = field(default_factory=dict)
    brand_names: dict[str, str] = field(default_factory=dict)
    brand: dict[str, int] = field(default_factory=dict)
    product_type: dict[str, int] = field(default_factory=dict)
    size: dict[str, int] = field(default_factory=dict)
    color: dict[str, int] = field(default_factory=dict)


def compute_catalog_facet_counts(
    published_products: list[Any],
    product_contexts: dict[uuid.UUID, dict[str, Any]],
    collection_slugs: Iterable[str],
    matches_filters: Callable[..., bool],
    *,
    include_facets: bool,
    filters: Any = None,
) -> CatalogFacetCounts:
    """Count each facet after applying all other selected facet filters."""
    counts = CatalogFacetCounts(collection={slug: 0 for slug in collection_slugs})
    if not include_facets:
        return counts

    for published_product in published_products:
        context = product_contexts.get(published_product.id)
        if not context:
            continue
        product = context["product"]
        category_id = product.category_id
        if category_id and getattr(product, "category", None):
            counts.category_names[category_id] = product.category.name
        brand_name = context["brand_name"]
        if brand_name:
            counts.brand_names[context["brand_normalized"]] = brand_name

        if matches_filters(published_product, ignore_collection=True):
            for slug in context["collections"]:
                if slug in counts.collection:
                    counts.collection[slug] += 1
        if category_id and matches_filters(published_product, ignore_category=True):
            key = str(category_id)
            counts.category[key] = counts.category.get(key, 0) + 1
        if brand_name and matches_filters(published_product, ignore_brand=True):
            key = context["brand_normalized"]
            counts.brand[key] = counts.brand.get(key, 0) + 1
        if matches_filters(published_product, ignore_type=True):
            key = context["product_type"] or "OTHER"
            counts.product_type[key] = counts.product_type.get(key, 0) + 1
        sizes, colors = context["available_sizes"], context["available_colors"]
        variants = context.get("available_variant_facets", [])
        if variants and filters:
            if filters.colors:
                sizes = {size for variant_sizes, variant_colors in variants
                         if any(color.lower() in filters.colors for color in variant_colors)
                         for size in variant_sizes}
            if filters.sizes:
                colors = {color for variant_sizes, variant_colors in variants
                          if any(size.lower() in filters.sizes for size in variant_sizes)
                          for color in variant_colors}
        if matches_filters(published_product, ignore_size=True):
            for value in sizes:
                counts.size[value] = counts.size.get(value, 0) + 1
        if matches_filters(published_product, ignore_color=True):
            for value in colors:
                counts.color[value] = counts.color.get(value, 0) + 1
    return counts
