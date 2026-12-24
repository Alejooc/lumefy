"""Public storefront product projections shared by catalog and detail routes."""
from __future__ import annotations

import uuid
from typing import Any

from app.models.product import Product
from app.models.storefront import PublishedProduct
from app.models.storefront_promotion import StorefrontPromotion
from app.schemas import storefront as schemas
from app.services.pricing import ProductPricing
from app.services.storefront_checkout_products import published_unit_price as _published_unit_price
from app.services.storefront_promotions import apply_promotion
from app.services.storefront_variant_facets import _extract_variant_facets

def safe_float(value: Any, default: float = 0.0) -> float:
    try:
        if value is None:
            return default
        return float(value)
    except (TypeError, ValueError):
        return default


def serialize_public_product(
    published_product: PublishedProduct,
    product: Product,
    stock_map: dict[tuple[uuid.UUID, uuid.UUID | None], float] | None = None,
    *,
    compact: bool = False,
    pricing: ProductPricing | None = None,
    promotion: StorefrontPromotion | None = None,
) -> schemas.PublicProduct:
    title = (published_product.custom_title or product.name or "").strip()
    seo_title = (getattr(published_product, "seo_title", None) or title).strip() or title
    seo_description = None
    if not compact:
        seo_description = (
            getattr(published_product, "seo_description", None)
            or getattr(published_product, "custom_description", None)
            or product.description
            or ""
        ).strip() or None
    # Catalog cards do not render descriptions. Some provider descriptions
    # contain complete HTML galleries, so sending them with every page makes
    # the RSC payload unnecessarily large. Detail pages still receive the
    # complete description through the default ``compact=False`` path.
    description = (
        (published_product.custom_description or product.description or "").strip() or None
        if not compact
        else None
    )
    base_price = pricing.base_price if pricing else float(product.price or 0)
    stock_map = stock_map or {}
    has_variant_stock = any((product.id, variant.id) in stock_map for variant in product.variants or [])
    shared_stock = max(0.0, safe_float(stock_map.get((product.id, None), 0.0))) if not has_variant_stock else 0.0
    variants: list[schemas.PublicProductVariant] = []
    for variant in product.variants or []:
        regular_variant_price = _published_unit_price(published_product, product, variant, pricing)
        variant_price, _variant_discount = apply_promotion(regular_variant_price, promotion)
        variant_stock = max(0.0, safe_float(stock_map.get((product.id, variant.id), shared_stock)))
        variant_compare_at = (
            float(published_product.compare_at_price)
            if published_product.compare_at_price is not None
            else None
        )
        if promotion and regular_variant_price > variant_price:
            variant_compare_at = max(variant_compare_at or 0.0, regular_variant_price)
        variants.append(
            schemas.PublicProductVariant(
                id=variant.id,
                name=(variant.name or "").strip(),
                sku=variant.sku,
                attributes=variant.attributes if isinstance(variant.attributes, dict) else {},
                price=variant_price,
                compare_at_price=variant_compare_at,
                promotion_name=promotion.name if promotion else None,
                promotion_discount_type=promotion.discount_type if promotion else None,
                promotion_discount_value=float(promotion.discount_value) if promotion else None,
                promotion_discount_percent=(
                    float(promotion.discount_value)
                    if promotion and promotion.discount_type == "PERCENT"
                    else None
                ),
                in_stock=not bool(product.track_inventory) or variant_stock > 0,
                stock_quantity=variant_stock if product.track_inventory else None,
            )
        )
    sellable_variants = [variant for variant in product.variants or []
                         if not product.track_inventory or safe_float(stock_map.get((product.id, variant.id), shared_stock)) > 0]
    regular_product_price = min(
        (_published_unit_price(published_product, product, variant, pricing) for variant in sellable_variants or product.variants or []),
        default=_published_unit_price(published_product, product, None, pricing),
    )
    price, _product_discount = apply_promotion(regular_product_price, promotion)
    compare_at_price = (
        safe_float(published_product.compare_at_price)
        if published_product.compare_at_price is not None
        else None
    )
    if promotion and regular_product_price > price:
        compare_at_price = max(compare_at_price or 0.0, regular_product_price)
    image_url = published_product.product.image_url or product.image_url
    gallery: list[str] = []
    seen_gallery: set[str] = set()
    for candidate in [image_url, *(img.image_url for img in sorted(product.images or [], key=lambda item: item.order))]:
        normalized_candidate = str(candidate or "").strip()
        candidate_key = normalized_candidate.casefold()
        if normalized_candidate and candidate_key not in seen_gallery:
            seen_gallery.add(candidate_key)
            gallery.append(normalized_candidate)
    if compact:
        # Listing cards only use the primary and hover image. Keep detail
        # responses unchanged while avoiding needless gallery URLs in pages.
        gallery = gallery[:2]
    available_sizes, available_colors = _extract_variant_facets(product.variants or [])
    is_tracked = bool(product.track_inventory)
    if variants and has_variant_stock:
        available_stock = sum(float(variant.stock_quantity or 0) for variant in variants) if is_tracked else None
    else:
        available_stock = max(0.0, safe_float(stock_map.get((product.id, None), 0.0))) if is_tracked else None
    return schemas.PublicProduct(
        id=published_product.id,
        product_id=product.id,
        slug=published_product.slug,
        title=title,
        description=description,
        category_name=product.category.name if getattr(product, "category", None) else None,
        brand_name=product.brand.name if getattr(product, "brand", None) else None,
        product_type=product.product_type,
        available_sizes=available_sizes,
        available_colors=available_colors,
        variants=variants,
        image_url=image_url,
        gallery=gallery,
        price=price,
        base_price=base_price,
        compare_at_price=compare_at_price,
        promotion_name=promotion.name if promotion else None,
        promotion_discount_type=promotion.discount_type if promotion else None,
        promotion_discount_value=float(promotion.discount_value) if promotion else None,
        promotion_discount_percent=(
            float(promotion.discount_value)
            if promotion and promotion.discount_type == "PERCENT"
            else None
        ),
        is_featured=bool(published_product.is_featured),
        show_stock=is_tracked,
        in_stock=not is_tracked or bool(available_stock and available_stock > 0),
        stock_quantity=available_stock,
        seo_title=seo_title,
        seo_description=seo_description,
    )


def public_product_starting_price(
    published_product: PublishedProduct,
    product: Product,
    pricing: ProductPricing | None = None,
    promotion: StorefrontPromotion | None = None,
    stock_map: dict[tuple[uuid.UUID, uuid.UUID | None], float] | None = None,
) -> float:
    """Return the lowest sellable variant price used by catalog filters/sort."""
    base_price = pricing.base_price if pricing else float(product.price or 0)
    if not product.variants:
        regular_price = _published_unit_price(published_product, product, None, pricing)
        return apply_promotion(regular_price, promotion)[0]
    variants = product.variants
    if stock_map is not None and product.track_inventory:
        has_variant_stock = any((product.id, variant.id) in stock_map for variant in variants)
        shared_stock = 0 if has_variant_stock else stock_map.get((product.id, None), 0)
        variants = [variant for variant in variants if stock_map.get((product.id, variant.id), shared_stock) > 0] or variants
    prices = [
        apply_promotion(_published_unit_price(published_product, product, variant, pricing), promotion)[0]
        for variant in variants
    ]
    return min(prices, default=safe_float(published_product.price_override, base_price))
