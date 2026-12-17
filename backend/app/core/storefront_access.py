from fastapi import Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import auth
from app.core.database import get_db
from app.core.permissions import PermissionChecker
from app.models.app_definition import AppDefinition
from app.models.company_app_install import CompanyAppInstall
from app.models.storefront import Storefront
from app.models.user import User


def ecommerce_install_query(company_id):
    return select(CompanyAppInstall.id).join(
        AppDefinition, AppDefinition.id == CompanyAppInstall.app_id
    ).where(
        CompanyAppInstall.company_id == company_id,
        CompanyAppInstall.is_enabled.is_(True),
        AppDefinition.slug == "ecommerce",
        AppDefinition.is_active.is_(True),
    )


def public_ecommerce_enabled():
    return ecommerce_install_query(Storefront.company_id).correlate(Storefront).exists()


class StorefrontPermissionChecker(PermissionChecker):
    def __init__(self, permission: str):
        super().__init__(permission)

    async def __call__(self, user: User = Depends(auth.get_current_user), db: AsyncSession = Depends(get_db)) -> User:
        super().__call__(user)
        if not await db.scalar(ecommerce_install_query(user.company_id)):
            raise HTTPException(status_code=403, detail="Ecommerce no está habilitado")
        return user
