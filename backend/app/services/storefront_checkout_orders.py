"""Persistence reads for idempotent public checkout orders."""

from __future__ import annotations

from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.sale import Sale, SaleItem
from app.models.storefront import StorefrontOrder


async def find_idempotent_checkout_order(
    db: AsyncSession, storefront_id: Any, idempotency_key: str,
) -> StorefrontOrder | None:
    """Find this store's active replay and preload its sale for response shaping."""
    result = await db.execute(
        select(StorefrontOrder)
        .options(selectinload(StorefrontOrder.sale))
        .where(
            StorefrontOrder.storefront_id == storefront_id,
            StorefrontOrder.idempotency_key == idempotency_key,
            StorefrontOrder.is_active == True,
        )
    )
    return result.scalars().first()


async def lock_storefront_checkout_order_for_payment(
    db: AsyncSession, storefront_id: Any, sale_id: Any,
) -> StorefrontOrder | None:
    """Lock an active order in its storefront and preload sale line relations."""
    sale = selectinload(StorefrontOrder.sale)
    result = await db.execute(
        select(StorefrontOrder)
        .options(
            sale.selectinload(Sale.items).selectinload(SaleItem.product),
            sale.selectinload(Sale.items).selectinload(SaleItem.variant),
        )
        .where(
            StorefrontOrder.storefront_id == storefront_id,
            StorefrontOrder.sale_id == sale_id,
            StorefrontOrder.is_active == True,
        )
        .with_for_update()
    )
    return result.scalars().first()
