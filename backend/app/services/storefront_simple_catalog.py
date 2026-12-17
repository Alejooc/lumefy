"""Queries for compact public catalog pages and warehouse availability."""
from __future__ import annotations

import uuid
from sqlalchemy import select, func, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import load_only
from sqlalchemy.orm.attributes import set_committed_value

from app.models.brand import Brand
from app.models.category import Category
from app.models.inventory import Inventory
from app.models.product import Product
from app.models.product_image import ProductImage
from app.models.product_variant import ProductVariant
from app.models.storefront import PublishedProduct, Storefront
from app.models.warehouse import Warehouse
from app.schemas import storefront as schemas
from app.services.pricing import load_price_list_context, resolve_product_pricing
from app.services.storefront_catalog import safe_float as _safe_float, serialize_public_product as _serialize_public_product
from app.services.storefront_fulfillment import resolve_storefront_fulfillment_warehouse as _resolve_storefront_fulfillment_warehouse
from app.services.storefront_promotions import load_storefront_promotion_context


async def get_storefront_stock_map(
    db: AsyncSession,
    storefront: Storefront,
    product_ids: list[uuid.UUID],
    warehouse: Warehouse | None = None,
) -> dict[tuple[uuid.UUID, uuid.UUID | None], float]:
    if not product_ids:
        return {}
    warehouse = warehouse or await _resolve_storefront_fulfillment_warehouse(db, storefront)
    result = await db.execute(
        select(Inventory.product_id, Inventory.variant_id, Inventory.quantity, Inventory.reserved_quantity).where(
            Inventory.warehouse_id == warehouse.id,
            Inventory.product_id.in_(product_ids),
        )
    )
    stock: dict[tuple[uuid.UUID, uuid.UUID | None], float] = {}
    for product_id, variant_id, quantity, reserved_quantity in result.all():
        key = (product_id, variant_id)
        stock[key] = stock.get(key, 0.0) + max(0.0, _safe_float(quantity) - _safe_float(reserved_quantity))
    return stock


async def read_simple_public_catalog(
    db: AsyncSession,
    storefront: Storefront,
    fulfillment_warehouse: Warehouse,
    *,
    page: int,
    page_size: int,
    sort: str,
) -> schemas.PublicCatalogResponse:
    """Load an unfiltered catalog page without materializing the full catalog."""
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
        PublishedProduct.show_stock,
        PublishedProduct.sort_order,
        PublishedProduct.created_at,
        # The public serializer exposes SEO fallbacks even for compact
        # catalog cards. Load them explicitly so AsyncSession never attempts
        # a deferred lazy load while serializing the response.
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
    available_inventory = (
        select(Inventory.id)
        .where(
            Inventory.warehouse_id == fulfillment_warehouse.id,
            Inventory.product_id == Product.id,
            Inventory.quantity > Inventory.reserved_quantity,
        )
        .correlate(Product)
        .exists()
    )
    catalog_filters = [
        PublishedProduct.storefront_id == storefront.id,
        PublishedProduct.is_active == True,
        PublishedProduct.is_published == True,
        Product.is_active == True,
        or_(
            Product.track_inventory.is_(False),
            Product.track_inventory.is_(None),
            available_inventory,
        ),
    ]
    total_products = int(
        await db.scalar(
            select(func.count(PublishedProduct.id))
            .join(Product, PublishedProduct.product_id == Product.id)
            .where(*catalog_filters)
        )
        or 0
    )
    total_pages = max(1, (total_products + page_size - 1) // page_size)
    current_page = min(max(1, page), total_pages)
    order_by = (
        [PublishedProduct.created_at.asc(), PublishedProduct.id.asc()]
        if sort == "oldest"
        else [PublishedProduct.created_at.desc(), PublishedProduct.id.desc()]
    )
    result = await db.execute(
        select(PublishedProduct, Product)
        .options(
            load_only(*published_product_columns),
            load_only(*product_columns),
        )
        .join(Product, PublishedProduct.product_id == Product.id)
        .where(*catalog_filters)
        .order_by(*order_by)
        .offset((current_page - 1) * page_size)
        .limit(page_size)
    )
    rows = result.all()
    published_products: list[PublishedProduct] = []
    products_by_id: dict[uuid.UUID, Product] = {}
    for published_product, product in rows:
        set_committed_value(published_product, "product", product)
        published_products.append(published_product)
        products_by_id[product.id] = product

    product_ids = list(products_by_id)
    variant_by_product: dict[uuid.UUID, list[ProductVariant]] = {}
    if product_ids:
        variants_result = await db.execute(
            select(ProductVariant)
            .options(
                load_only(
                    ProductVariant.id,
                    ProductVariant.product_id,
                    ProductVariant.name,
                    ProductVariant.sku,
                    ProductVariant.barcode,
                    ProductVariant.price_extra,
                    ProductVariant.cost_extra,
                    ProductVariant.price,
                    ProductVariant.cost,
                    ProductVariant.attributes,
                )
            )
            .where(ProductVariant.product_id.in_(product_ids))
        )
        for variant in variants_result.scalars().all():
            variant_by_product.setdefault(variant.product_id, []).append(variant)

    category_ids = {product.category_id for product in products_by_id.values() if product.category_id}
    if category_ids:
        categories_result = await db.execute(
            select(Category)
            .options(load_only(Category.id, Category.name))
            .where(Category.id.in_(category_ids))
        )
        categories_by_id = {category.id: category for category in categories_result.scalars().all()}
    else:
        categories_by_id = {}

    brand_ids = {product.brand_id for product in products_by_id.values() if product.brand_id}
    if brand_ids:
        brands_result = await db.execute(
            select(Brand)
            .options(load_only(Brand.id, Brand.name))
            .where(Brand.id.in_(brand_ids))
        )
        brands_by_id = {brand.id: brand for brand in brands_result.scalars().all()}
    else:
        brands_by_id = {}

    for product in products_by_id.values():
        set_committed_value(product, "variants", variant_by_product.get(product.id, []))
        set_committed_value(product, "category", categories_by_id.get(product.category_id))
        set_committed_value(product, "brand", brands_by_id.get(product.brand_id))

    pricing_context = await load_price_list_context(db, storefront.price_list_id, product_ids)
    pricing_by_product = {
        product_id: resolve_product_pricing(pricing_context, product)
        for product_id, product in products_by_id.items()
    }
    promotion_context = await load_storefront_promotion_context(
        db,
        storefront.id,
        [published_product.id for published_product in published_products],
    )
    if product_ids:
        images_result = await db.execute(
            select(ProductImage)
            .where(ProductImage.product_id.in_(product_ids))
            .order_by(ProductImage.product_id.asc(), ProductImage.order.asc(), ProductImage.created_at.asc())
        )
        images_by_product: dict[uuid.UUID, list[ProductImage]] = {}
        for image in images_result.scalars().all():
            images_by_product.setdefault(image.product_id, []).append(image)
        for product in products_by_id.values():
            set_committed_value(product, "images", images_by_product.get(product.id, []))

    stock_map = await get_storefront_stock_map(
        db,
        storefront,
        product_ids,
        warehouse=fulfillment_warehouse,
    )
    return schemas.PublicCatalogResponse(
        items=[
            _serialize_public_product(
                published_product,
                published_product.product,
                stock_map,
                compact=True,
                pricing=pricing_by_product.get(published_product.product_id),
                promotion=promotion_context.by_published_product.get(published_product.id),
            )
            for published_product in published_products
            if published_product.product
        ],
        total_products=total_products,
        current_page=current_page,
        page_size=page_size,
        total_pages=total_pages,
    )
