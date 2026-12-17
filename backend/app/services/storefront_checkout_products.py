"""Checkout product pricing and promotion resolution."""
import uuid

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.storefront import PublishedProduct, Storefront
from app.schemas import storefront as schemas
from app.services.pricing import ProductPricing, load_price_list_context, resolve_product_pricing
from app.services.storefront_promotions import (
    apply_promotion, apply_buy_x_get_y_promotions, get_storefront_promotion_by_code,
    load_storefront_buy_x_get_y_promotions, load_storefront_promotion_context,
    meets_minimum_requirement, promotion_cart_totals,
)


def _safe_float(value, default: float = 0.0) -> float:
    try:
        return default if value is None else float(value)
    except (TypeError, ValueError):
        return default


def published_unit_price(
    published_product: PublishedProduct,
    product: Product,
    variant: ProductVariant | None,
    pricing: ProductPricing | None = None,
) -> float:
    base_price = pricing.base_price if pricing else float(product.price or 0)
    raw_price = (
        pricing.variant_prices.get(variant.id, float(variant.price) if variant.price is not None else base_price + float(variant.price_extra or 0))
        if variant and pricing
        else float(variant.price) if variant and variant.price is not None
        else float(product.price or 0) + float(variant.price_extra or 0) if variant
        else base_price if pricing else float(product.price or 0)
    )
    unit_price = _safe_float(published_product.price_override, raw_price)
    if variant and published_product.price_override is not None and base_price:
        unit_price = float(published_product.price_override) + (raw_price - base_price)
    return max(0.0, unit_price)


async def load_checkout_products(
    db: AsyncSession,
    storefront_id: uuid.UUID,
    items: list[schemas.PublicCheckoutItemInput],
    promotion_code: str | None = None,
    customer_email: str | None = None,
) -> tuple[list[schemas.PublicCheckoutPreviewItem], float]:
    if not items:
        raise HTTPException(status_code=400, detail="At least one item is required")

    merged: dict[tuple[uuid.UUID, uuid.UUID | None], float] = {}
    for item in items:
        if item.quantity <= 0:
            raise HTTPException(status_code=400, detail="Item quantity must be greater than zero")
        key = (item.published_product_id, item.variant_id)
        merged[key] = merged.get(key, 0.0) + float(item.quantity)

    published_ids = list({published_id for published_id, _variant_id in merged})
    result = await db.execute(
        select(PublishedProduct)
        .options(
            selectinload(PublishedProduct.product),
            selectinload(PublishedProduct.product).selectinload(Product.category),
            selectinload(PublishedProduct.product).selectinload(Product.brand),
            selectinload(PublishedProduct.product).selectinload(Product.variants),
        )
        .where(
            PublishedProduct.storefront_id == storefront_id,
            PublishedProduct.id.in_(published_ids),
            PublishedProduct.is_active == True,
            PublishedProduct.is_published == True,
        )
    )
    published_map: dict[uuid.UUID, PublishedProduct] = {item.id: item for item in result.scalars().all()}

    if len(published_map) != len(published_ids):
        raise HTTPException(status_code=400, detail="One or more products are not available in this storefront")

    price_list_id = await db.scalar(select(Storefront.price_list_id).where(Storefront.id == storefront_id))
    pricing_context = await load_price_list_context(
        db,
        price_list_id,
        [published.product_id for published in published_map.values()],
    )
    explicit_promotion = (
        await get_storefront_promotion_by_code(
            db,
            storefront_id,
            promotion_code,
            customer_email=customer_email,
        )
        if promotion_code
        else None
    )
    include_automatic = not (
        explicit_promotion
        and not explicit_promotion.combines_with_product
        and explicit_promotion.target_type in {"COLLECTION", "PRODUCT", "ORDER", "SHIPPING"}
    )
    buy_get_promotions = await load_storefront_buy_x_get_y_promotions(
        db,
        storefront_id,
        code=promotion_code,
        customer_email=customer_email,
    )
    if (
        explicit_promotion
        and explicit_promotion.promotion_type != "BUY_X_GET_Y"
        and not explicit_promotion.combines_with_product
    ):
        buy_get_promotions = []
    if any(not promotion.combines_with_product for promotion in buy_get_promotions):
        include_automatic = False
    promotion_context = await load_storefront_promotion_context(
        db,
        storefront_id,
        published_ids,
        code=promotion_code,
        include_automatic=include_automatic,
        include_minimum=True,
        customer_email=customer_email,
    )

    rows: list[schemas.PublicCheckoutPreviewItem] = []
    subtotal = 0.0
    for (published_id, variant_id), quantity in merged.items():
        published = published_map[published_id]
        product = published.product
        if not product:
            raise HTTPException(status_code=400, detail="One or more products are not available")
        variant = None
        if variant_id:
            variant = next((entry for entry in product.variants or [] if entry.id == variant_id), None)
            if not variant:
                raise HTTPException(status_code=400, detail=f"La variante seleccionada no pertenece a '{product.name}'")
        elif product.variants:
            # A product with exactly one variant is unambiguous. Older carts
            # may not have persisted its variant id, so resolve that legacy
            # entry instead of blocking checkout. Products with multiple
            # options still require an explicit customer selection.
            if len(product.variants) == 1:
                variant = product.variants[0]
                variant_id = variant.id
            else:
                raise HTTPException(status_code=400, detail=f"Selecciona una variante para '{product.name}'")
        pricing = resolve_product_pricing(pricing_context, product)
        original_unit_price = published_unit_price(published, product, variant, pricing)
        promotion = promotion_context.by_published_product.get(published.id)
        unit_price, promotion_discount_amount = apply_promotion(original_unit_price, promotion)
        line_subtotal = unit_price * quantity
        subtotal += line_subtotal
        rows.append(
            schemas.PublicCheckoutPreviewItem(
                published_product_id=published.id,
                product_id=product.id,
                variant_id=variant_id,
                slug=published.slug,
                title=(product.name or "").strip(),
                variant_name=variant.name if variant else None,
                quantity=quantity,
                unit_price=unit_price,
                line_subtotal=line_subtotal,
                original_unit_price=original_unit_price,
                promotion_discount_amount=promotion_discount_amount,
                promotion_name=promotion.name if promotion else None,
                promotion_discount_type=promotion.discount_type if promotion else None,
                promotion_discount_value=float(promotion.discount_value) if promotion else None,
                promotion_discount_percent=(
                    float(promotion.discount_value)
                    if promotion and promotion.discount_type == "PERCENT"
                    else None
                ),
            )
        )

    # A product/collection promotion with a minimum requirement cannot be
    # shown as active in the catalog, where the cart is unknown. At checkout
    # we have the full cart, so remove it when its selected target does not
    # reach the configured minimum.
    minimum_promotions = {
        promotion.id: promotion
        for promotion in promotion_context.by_published_product.values()
        if promotion.minimum_requirement != "NONE"
    }
    for promotion in minimum_promotions.values():
        promotion_subtotal, promotion_quantity = await promotion_cart_totals(db, promotion, rows)
        if meets_minimum_requirement(
            promotion,
            subtotal=promotion_subtotal,
            quantity=promotion_quantity,
        ):
            continue
        for row in rows:
            row_promotion = promotion_context.by_published_product.get(row.published_product_id)
            if row_promotion and row_promotion.id == promotion.id:
                row.unit_price = row.original_unit_price or 0.0
                row.line_subtotal = row.unit_price * row.quantity
                row.promotion_discount_amount = 0.0
                row.promotion_name = None
                row.promotion_discount_type = None
                row.promotion_discount_value = None
                row.promotion_discount_percent = None
    await apply_buy_x_get_y_promotions(db, rows, buy_get_promotions)
    subtotal = sum(float(row.line_subtotal or 0.0) for row in rows)
    return rows, subtotal
