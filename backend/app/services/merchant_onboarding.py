"""Read current merchant setup from tenant-owned records."""
from sqlalchemy import exists, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.permissions import _has_permission
from app.models.branch import Branch
from app.models.warehouse import Warehouse
from app.models.product import Product
from app.models.sale import Sale, SaleStatus
from app.models.storefront import Storefront, PublishedProduct, StorefrontDomain, StorePaymentGateway
from app.models.company_app_install import CompanyAppInstall
from app.models.app_definition import AppDefinition


async def merchant_onboarding(db: AsyncSession, user) -> list[dict]:
    if not user.company_id:
        return []
    permissions = (user.role.permissions if user.role else None) or {}

    def can(permission):
        return user.is_superuser or permissions.get("all") or _has_permission(permissions, permission)

    company = user.company_id
    store_enabled = bool(await db.scalar(select(exists(
        select(CompanyAppInstall.id).join(AppDefinition, CompanyAppInstall.app_id == AppDefinition.id)
        .where(CompanyAppInstall.company_id == company, CompanyAppInstall.is_enabled.is_(True),
               AppDefinition.slug == "ecommerce", AppDefinition.is_active.is_(True))
    )))) if can("manage_storefront") else False
    checks = [
        ("branch", "manage_settings", select(Branch.id).where(Branch.company_id == company, Branch.is_active.is_(True))),
        ("warehouse", "manage_inventory", select(Warehouse.id).where(Warehouse.company_id == company, Warehouse.is_active.is_(True))),
        ("product", "manage_inventory", select(Product.id).where(Product.company_id == company, Product.is_active.is_(True))),
        ("price", "manage_inventory", select(Product.id).where(Product.company_id == company, Product.is_active.is_(True), Product.price > 0)),
        ("publication", "manage_storefront", select(PublishedProduct.id).join(Storefront, PublishedProduct.storefront_id == Storefront.id)
         .where(Storefront.company_id == company, Storefront.is_enabled.is_(True), PublishedProduct.is_published.is_(True))),
        ("domain", "manage_storefront", select(StorefrontDomain.id).join(Storefront, StorefrontDomain.storefront_id == Storefront.id)
         .where(Storefront.company_id == company, StorefrontDomain.is_verified.is_(True),
                StorefrontDomain.provisioning_status == "ACTIVE")),
        ("payments", "manage_storefront", select(StorePaymentGateway.id).join(Storefront, StorePaymentGateway.storefront_id == Storefront.id)
         .where(Storefront.company_id == company, Storefront.is_enabled.is_(True),
                StorePaymentGateway.is_enabled.is_(True), StorePaymentGateway.is_sandbox.is_(False))),
        ("first_sale", "manage_sales", select(Sale.id).where(Sale.company_id == company, Sale.status == SaleStatus.COMPLETED)),
    ]
    result = []
    for key, permission, query in checks:
        if key in ("publication", "domain", "payments") and not store_enabled:
            continue
        if can(permission):
            done = bool(await db.scalar(select(exists(query))))
            result.append({"id": key, "done": done})
    return result
