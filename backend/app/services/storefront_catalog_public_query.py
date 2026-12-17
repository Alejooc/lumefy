"""SQL query construction for the public storefront product catalog."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy import func, or_, select
from sqlalchemy.orm import load_only

from app.models.brand import Brand
from app.models.category import Category
from app.models.inventory import Inventory
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.storefront import PublishedProduct, StoreCollection, StoreCollectionProduct


def build_public_catalog_query(
    *,
    storefront_id: Any,
    warehouse_id: Any,
    category_filter_selected: bool,
    category_ids: Sequence[Any],
    product_types: Sequence[str],
    brand_names: Sequence[str],
    published_product_ids: Sequence[Any],
    collection_slugs: Sequence[str],
    include_facets: bool,
    normalized_search: str,
):
    """Build a tenant-scoped published-product query with SQL-safe filters."""
    published_product_columns = [
        PublishedProduct.id,
        PublishedProduct.product_id,
        PublishedProduct.custom_title,
        PublishedProduct.seo_title,
        PublishedProduct.seo_description,
        PublishedProduct.slug,
        PublishedProduct.price_override,
        PublishedProduct.compare_at_price,
        PublishedProduct.is_featured,
        PublishedProduct.sort_order,
        PublishedProduct.created_at,
        # These fields are read by the public serializer; loading them avoids
        # deferred async relationship access.
        PublishedProduct.seo_title,
        PublishedProduct.seo_description,
    ]
    product_columns = [
        Product.id,
        Product.name,
        Product.image_url,
        Product.product_type,
        Product.price,
        Product.track_inventory,
        Product.category_id,
        Product.brand_id,
    ]
    if normalized_search:
        published_product_columns.append(PublishedProduct.custom_description)
        product_columns.append(Product.description)

    query = (
        select(PublishedProduct, Product)
        .options(load_only(*published_product_columns), load_only(*product_columns))
        .join(Product, PublishedProduct.product_id == Product.id)
        .where(
            PublishedProduct.storefront_id == storefront_id,
            PublishedProduct.is_active == True,
            PublishedProduct.is_published == True,
            Product.is_active == True,
        )
    )
    if category_filter_selected:
        query = query.where(Product.category_id.in_(category_ids))
    if product_types:
        query = query.where(Product.product_type.in_(product_types))
    if brand_names:
        query = query.where(Product.brand.has(func.lumefy_unaccent(func.lower(Brand.name)).in_(brand_names)))
    if published_product_ids:
        query = query.where(PublishedProduct.id.in_(published_product_ids))
    if collection_slugs and not include_facets:
        selected_collection_exists = (
            select(StoreCollectionProduct.id)
            .join(StoreCollection, StoreCollection.id == StoreCollectionProduct.collection_id)
            .where(
                StoreCollectionProduct.published_product_id == PublishedProduct.id,
                StoreCollectionProduct.is_active == True,
                StoreCollection.storefront_id == storefront_id,
                StoreCollection.is_active == True,
                StoreCollection.is_visible == True,
                StoreCollection.slug.in_(collection_slugs),
            )
            .correlate(PublishedProduct)
            .exists()
        )
        query = query.where(selected_collection_exists)

    available_inventory = (
        select(Inventory.id)
        .where(
            Inventory.warehouse_id == warehouse_id,
            Inventory.product_id == Product.id,
            Inventory.quantity > Inventory.reserved_quantity,
        )
        .correlate(Product)
        .exists()
    )
    query = query.where(
        or_(Product.track_inventory.is_(False), Product.track_inventory.is_(None), available_inventory)
    )
    if normalized_search:
        search_filter = f"%{normalized_search}%"
        normalized_column = lambda column: func.lumefy_unaccent(func.lower(column)).ilike(search_filter)
        query = query.where(
            or_(
                normalized_column(Product.name),
                normalized_column(Product.sku),
                normalized_column(Product.description),
                Product.brand.has(normalized_column(Brand.name)),
                Product.category.has(normalized_column(Category.name)),
                normalized_column(PublishedProduct.custom_title),
                normalized_column(PublishedProduct.custom_description),
                normalized_column(PublishedProduct.slug),
                Product.variants.any(
                    or_(
                        normalized_column(ProductVariant.name),
                        normalized_column(ProductVariant.sku),
                        normalized_column(ProductVariant.barcode),
                    )
                ),
            )
        )
    return query
