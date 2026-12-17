"""Storefront fulfillment configuration lookups."""
import uuid

from fastapi import HTTPException
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.branch import Branch
from app.models.storefront import Storefront
from app.models.user import User
from app.models.warehouse import Warehouse


async def resolve_storefront_fulfillment_warehouse(db: AsyncSession, storefront: Storefront) -> Warehouse:
    if not storefront.fulfillment_warehouse_id:
        raise HTTPException(status_code=400, detail="Configura una bodega de fulfillment para la tienda")
    warehouse = await db.scalar(
        select(Warehouse).join(Branch).where(
            Warehouse.id == storefront.fulfillment_warehouse_id,
            Warehouse.is_active == True,
            Warehouse.allows_ecommerce == True,
            Branch.company_id == storefront.company_id,
        )
    )
    if not warehouse:
        raise HTTPException(status_code=400, detail="La bodega de fulfillment de la tienda no está disponible")
    return warehouse


async def resolve_default_user_for_company(db: AsyncSession, company_id: uuid.UUID) -> User:
    result = await db.execute(
        select(User).where(
            User.company_id == company_id,
            User.is_active == True,
            or_(User.role_id.is_not(None), User.is_superuser == True),
        ).order_by(User.created_at.asc())
    )
    user = result.scalars().first()
    if not user:
        raise HTTPException(status_code=400, detail="No active user available to register ecommerce orders")
    return user
