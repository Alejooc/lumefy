"""Server-side checkout discounts, shipping and tax."""

from dataclasses import replace
from datetime import datetime, timezone
from typing import Any

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.storefront import Storefront
from app.models.storefront_coupon import StorefrontCoupon
from app.services.storefront_promotions import (
    calculate_order_promotion, customer_has_used_code, get_storefront_promotion_by_code,
    load_storefront_order_promotion, load_storefront_shipping_promotion,
    meets_minimum_requirement, promotion_cart_totals,
)
from app.services.storefront_shipping import calculate_shipping


def _safe_float(value: Any, default: float = 0.0) -> float:
    try:
        return default if value is None else float(value)
    except (TypeError, ValueError):
        return default


def _safe_string(value: Any) -> str | None:
    if value is None:
        return None
    return str(value).strip() or None


async def _resolve_public_checkout_adjustments(
    db: AsyncSession,
    storefront: Storefront,
    payload: Any,
    subtotal: float,
    rows: list[Any] | None = None,
    customer_email: str | None = None,
) -> tuple[float, Any]:
    """Calculate checkout adjustments exclusively from storefront server settings."""
    discount = _safe_float(getattr(payload, "discount_amount", 0))
    shipping = _safe_float(getattr(payload, "shipping_amount", 0))
    coupon_code = _safe_string(getattr(payload, "coupon_code", None))

    if discount < 0 or shipping < 0:
        raise HTTPException(status_code=400, detail="Checkout adjustments cannot be negative")
    if discount > 0 or shipping > 0:
        raise HTTPException(
            status_code=400,
            detail="Descuentos, cupones y envío deben calcularse con las reglas configuradas de la tienda",
        )
    calculated_discount = 0.0
    promotion = None
    shipping_promotion = None
    now = datetime.now(timezone.utc)
    if coupon_code:
        promotion = await get_storefront_promotion_by_code(
            db,
            storefront.id,
            coupon_code,
            now=now,
            customer_email=customer_email,
        )
        if promotion:
            promotion_subtotal, quantity = await promotion_cart_totals(db, promotion, rows or [])
            if not meets_minimum_requirement(promotion, subtotal=promotion_subtotal, quantity=quantity):
                if promotion.minimum_requirement == "AMOUNT":
                    raise HTTPException(
                        status_code=400,
                        detail=f"La promoción requiere una compra mínima de {promotion.minimum_amount:g} en los productos seleccionados",
                    )
                raise HTTPException(
                    status_code=400,
                    detail=f"La promoción requiere al menos {promotion.minimum_quantity:g} artículos",
                )
            if customer_email and await customer_has_used_code(db, promotion, customer_email):
                if promotion.once_per_customer:
                    raise HTTPException(status_code=400, detail="Ya utilizaste esta promoción anteriormente")
            if promotion.target_type == "ORDER":
                calculated_discount = calculate_order_promotion(subtotal, promotion)
            if promotion.combines_with_order and promotion.target_type != "ORDER":
                order_promotion = await load_storefront_order_promotion(
                    db,
                    storefront.id,
                    now=now,
                    customer_email=customer_email,
                )
                if order_promotion and meets_minimum_requirement(
                    order_promotion,
                    subtotal=subtotal,
                    quantity=quantity,
                ):
                    calculated_discount = calculate_order_promotion(subtotal, order_promotion)
            if promotion.combines_with_shipping and promotion.target_type != "SHIPPING":
                shipping_promotion = await load_storefront_shipping_promotion(
                    db,
                    storefront.id,
                    now=now,
                    customer_email=customer_email,
                )
                if shipping_promotion and not meets_minimum_requirement(
                    shipping_promotion,
                    subtotal=subtotal,
                    quantity=quantity,
                ):
                    shipping_promotion = None
        elif coupon_code:
            coupon = await db.scalar(select(StorefrontCoupon).where(
                StorefrontCoupon.storefront_id == storefront.id,
                StorefrontCoupon.code == coupon_code.upper(),
                StorefrontCoupon.company_id == storefront.company_id,
                StorefrontCoupon.is_active == True,
                StorefrontCoupon.is_enabled == True,
            ))
            if not coupon or (coupon.starts_at and coupon.starts_at > now) or (coupon.ends_at and coupon.ends_at < now):
                raise HTTPException(status_code=400, detail="Cupón inválido o vencido")
            if subtotal < coupon.minimum_amount:
                raise HTTPException(status_code=400, detail=f"El cupón requiere una compra mínima de {coupon.minimum_amount:g}")
            calculated_discount = subtotal * coupon.value / 100 if coupon.discount_type == "PERCENT" else coupon.value
            calculated_discount = min(subtotal, calculated_discount)
    elif rows is not None:
        promotion = await load_storefront_order_promotion(
            db,
            storefront.id,
            now=now,
            customer_email=customer_email,
        )
        if promotion and meets_minimum_requirement(
            promotion,
            subtotal=subtotal,
            quantity=sum(float(row.quantity or 0) for row in rows),
        ):
            calculated_discount = calculate_order_promotion(subtotal, promotion)
        shipping_promotion = await load_storefront_shipping_promotion(
            db,
            storefront.id,
            now=now,
            customer_email=customer_email,
        )
        if shipping_promotion and not meets_minimum_requirement(
            shipping_promotion,
            subtotal=subtotal,
            quantity=sum(float(row.quantity or 0) for row in rows),
        ):
            shipping_promotion = None
    if rows is None:
        settings = storefront.checkout_settings or {}
        flat_shipping = max(0.0, _safe_float(settings.get("flat_shipping_rate")))
        free_shipping_threshold = max(0.0, _safe_float(settings.get("free_shipping_threshold")))
        calculated_shipping = 0.0 if free_shipping_threshold and subtotal >= free_shipping_threshold else flat_shipping
        return calculated_discount, calculated_shipping

    shipping = await calculate_shipping(
        db,
        storefront,
        rows,
        subtotal,
        address=getattr(payload, "address", None),
        payment_provider=getattr(payload, "payment_provider", None),
        method_id=getattr(payload, "shipping_method_id", None),
    )
    if (promotion and promotion.target_type == "SHIPPING") or shipping_promotion:
        shipping = replace(shipping, shipping=0.0)
    return calculated_discount, shipping


def _calculate_checkout_tax(
    storefront: Storefront,
    subtotal: float,
    discount: float,
    shipping: float,
) -> float:
    """Calculate tax only from the storefront's server-side checkout policy."""
    config = storefront.checkout_settings or {}
    rate = max(0.0, _safe_float(config.get("tax_rate")))
    if not rate:
        return 0.0
    taxable_amount = max(0.0, subtotal - discount)
    if bool(config.get("tax_shipping")):
        taxable_amount += max(0.0, shipping)
    divisor = 1 + (rate / 100)
    if bool(config.get("tax_included")):
        return round(taxable_amount - (taxable_amount / divisor), 2)
    return round(taxable_amount * (rate / 100), 2)
