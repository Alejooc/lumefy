"""Batch loading of relationships needed by the public catalog serializer."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only
from sqlalchemy.orm.attributes import set_committed_value

from app.models.brand import Brand
from app.models.category import Category
from app.models.product import Product
from app.models.product_image import ProductImage
from app.models.product_variant import ProductVariant
from app.models.storefront import PublishedProduct


async def attach_public_catalog_relations(
    db: AsyncSession,
    rows: Sequence[tuple[PublishedProduct, Product]],
) -> tuple[list[PublishedProduct], dict[Any, Product]]:
    """Attach preloaded product, variant, category, and brand rows without lazy loads."""
    published_products: list[PublishedProduct] = []
    products_by_id: dict[Any, Product] = {}
    for published_product, product in rows:
        set_committed_value(published_product, "product", product)
        published_products.append(published_product)
        products_by_id[product.id] = product

    product_ids = list(products_by_id)
    variants_by_product: dict[Any, list[ProductVariant]] = {}
    if product_ids:
        variants_result = await db.execute(
            select(ProductVariant)
            .options(load_only(
                ProductVariant.id,
                ProductVariant.product_id,
                ProductVariant.name,
                ProductVariant.sku,
                ProductVariant.barcode,
                ProductVariant.price_extra,
                ProductVariant.price,
                ProductVariant.attributes,
            ))
            .where(ProductVariant.product_id.in_(product_ids))
        )
        for variant in variants_result.scalars().all():
            variants_by_product.setdefault(variant.product_id, []).append(variant)

        category_ids = {product.category_id for product in products_by_id.values() if product.category_id}
        categories_by_id: dict[Any, Category] = {}
        if category_ids:
            categories_result = await db.execute(
                select(Category)
                .options(load_only(Category.id, Category.name))
                .where(Category.id.in_(category_ids))
            )
            categories_by_id = {category.id: category for category in categories_result.scalars().all()}

        brand_ids = {product.brand_id for product in products_by_id.values() if product.brand_id}
        brands_by_id: dict[Any, Brand] = {}
        if brand_ids:
            brands_result = await db.execute(
                select(Brand)
                .options(load_only(Brand.id, Brand.name))
                .where(Brand.id.in_(brand_ids))
            )
            brands_by_id = {brand.id: brand for brand in brands_result.scalars().all()}

        for product in products_by_id.values():
            set_committed_value(product, "variants", variants_by_product.get(product.id, []))
            set_committed_value(product, "category", categories_by_id.get(product.category_id))
            set_committed_value(product, "brand", brands_by_id.get(product.brand_id))

    return published_products, products_by_id


async def attach_visible_product_images(
    db: AsyncSession, published_products: Sequence[PublishedProduct],
) -> None:
    """Load galleries only for the current result page and attach them eagerly."""
    if not published_products:
        return
    product_ids = [item.product_id for item in published_products]
    result = await db.execute(
        select(ProductImage)
        .where(ProductImage.product_id.in_(product_ids))
        .order_by(ProductImage.product_id.asc(), ProductImage.order.asc(), ProductImage.created_at.asc())
    )
    images_by_product: dict[Any, list[ProductImage]] = {}
    for image in result.scalars().all():
        images_by_product.setdefault(image.product_id, []).append(image)
    for published_product in published_products:
        if published_product.product:
            set_committed_value(
                published_product.product,
                "images",
                images_by_product.get(published_product.product_id, []),
            )
