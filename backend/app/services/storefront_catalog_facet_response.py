"""Build the public response models for catalog facet options."""
from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from typing import Any

from app.schemas import storefront as schemas


def build_catalog_facet_response(
    *,
    include_facets: bool,
    collections: Sequence[Any],
    collection_counts: Mapping[str, int],
    category_names: Mapping[str, str],
    category_counts: Mapping[str, int],
    brand_names: Mapping[str, str],
    brand_counts: Mapping[str, int],
    type_counts: Mapping[str, int],
    size_counts: Mapping[str, int],
    color_counts: Mapping[str, int],
    selected_category_ids: set[Any],
    selected_collections: Sequence[str],
    selected_brands: Sequence[str],
    selected_types: Sequence[str],
    selected_sizes: Sequence[str],
    selected_colors: Sequence[str],
    slugify_text: Callable[[str], str],
    normalize_type: Callable[[str], str],
) -> dict[str, list[Any]]:
    """Build sorted category/collection/brand/type/size/color response lists."""
    if not include_facets:
        return {key: [] for key in ("categories", "collections", "brands", "product_types", "sizes", "colors")}

    return {
        "categories": [
            schemas.PublicCatalogCategory(
                name=name,
                slug=slugify_text(name) or str(category_id),
                products=category_counts.get(str(category_id), 0),
                is_refined=category_id in selected_category_ids,
            )
            for category_id, name in sorted(category_names.items(), key=lambda entry: entry[1].lower())
            if category_counts.get(str(category_id), 0) > 0 or category_id in selected_category_ids
        ],
        "collections": [
            schemas.PublicCatalogCategory(
                name=item.name,
                slug=item.slug,
                products=collection_counts.get(item.slug, 0),
                is_refined=item.slug in selected_collections,
            )
            for item in collections
            if collection_counts.get(item.slug, 0) > 0 or item.slug in selected_collections
        ],
        "brands": [
            schemas.PublicCatalogFacet(value=name, products=brand_counts.get(key, 0), is_refined=key in selected_brands)
            for key, name in sorted(brand_names.items(), key=lambda entry: entry[1].lower())
            if brand_counts.get(key, 0) > 0 or key in selected_brands
        ],
        "product_types": [
            schemas.PublicCatalogProductType(
                name=normalize_type(value), value=value, products=count, is_refined=value in selected_types
            )
            for value, count in sorted(type_counts.items(), key=lambda entry: entry[0])
            if count > 0 or value in selected_types
        ],
        "sizes": [
            schemas.PublicCatalogFacet(value=value, products=count, is_refined=value.lower() in selected_sizes)
            for value, count in sorted(size_counts.items(), key=lambda entry: entry[0])
            if count > 0 or value.lower() in selected_sizes
        ],
        "colors": [
            schemas.PublicCatalogFacet(value=value, products=count, is_refined=value.lower() in selected_colors)
            for value, count in sorted(color_counts.items(), key=lambda entry: entry[0])
            if count > 0 or value.lower() in selected_colors
        ],
    }
