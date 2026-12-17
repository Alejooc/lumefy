from typing import Any
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import func, select

from app.core.database import get_db
from app.core import auth
from app.core.permissions import PermissionChecker
from app.models.user import User
from app.models.company import Company
from app.schemas import company as schemas
from app.models.saas_billing import SaaSBillingRecord
from app.schemas import saas_billing as billing_schemas
from app.models.plan import Plan
from app.models.branch import Branch
from app.models.product import Product
from app.models.storefront import Storefront
from app.models.company_app_install import CompanyAppInstall
from app.core.plan_limits import resource_count_statement

router = APIRouter()

@router.get("/me", response_model=schemas.Company)
async def read_current_company(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
) -> Any:
    """
    Get the company context for the current tenant user.

    Every company user needs this read-only data during login to initialize the
    panel and its role-based navigation. Editing the company remains protected
    by ``manage_company`` in the endpoint below.
    """
    if not current_user.company_id:
        raise HTTPException(status_code=404, detail="User does not belong to any company")
        
    result = await db.execute(select(Company).where(Company.id == current_user.company_id))
    company = result.scalar_one_or_none()
    
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
        
    return company


@router.get("/me/billing", response_model=list[billing_schemas.SaaSBillingRecordOut])
async def read_current_company_billing(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
) -> list[billing_schemas.SaaSBillingRecordOut]:
    """Return the current tenant's SaaS billing history.

    The tenant can see only its own records. Verification and subscription
    changes remain restricted to the SaaS owner in the admin router.
    """
    if not current_user.company_id:
        raise HTTPException(status_code=404, detail="User does not belong to any company")

    result = await db.execute(
        select(SaaSBillingRecord)
        .where(SaaSBillingRecord.company_id == current_user.company_id)
        .order_by(SaaSBillingRecord.period_start.desc(), SaaSBillingRecord.created_at.desc())
    )
    return [billing_schemas.SaaSBillingRecordOut.model_validate(record) for record in result.scalars().all()]


@router.get("/me/plan-usage")
async def read_current_company_plan_usage(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
) -> dict[str, Any]:
    """Show the tenant's current plan limits beside actual resource usage."""
    if not current_user.company_id:
        raise HTTPException(status_code=404, detail="User does not belong to any company")

    company_result = await db.execute(select(Company).where(Company.id == current_user.company_id))
    company = company_result.scalar_one_or_none()
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")

    plan_result = await db.execute(
        select(Plan).where(
            func.upper(Plan.code) == (company.plan or "").strip().upper(),
            Plan.is_active.is_(True),
        )
    )
    plan = plan_result.scalar_one_or_none()
    if not plan:
        raise HTTPException(status_code=404, detail="El plan actual no está configurado")

    resources = {
        "users": User,
        "products": Product,
        "branches": Branch,
        "storefronts": Storefront,
        "apps": CompanyAppInstall,
    }
    usage: dict[str, int] = {}
    for resource, model in resources.items():
        result = await db.execute(resource_count_statement(model, current_user.company_id))
        usage[resource] = int(result.scalar() or 0)

    return {
        "plan_code": plan.code,
        "plan_name": plan.name,
        "limits": plan.limits or {},
        "usage": usage,
    }

@router.put("/me", response_model=schemas.Company)
async def update_current_company(
    company_in: schemas.CompanyUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_company")),
) -> Any:
    """
    Update current user's company details.
    """
    if not current_user.company_id:
        raise HTTPException(status_code=404, detail="User does not belong to any company")
        
    result = await db.execute(select(Company).where(Company.id == current_user.company_id))
    company = result.scalar_one_or_none()
    
    if not company:
        raise HTTPException(status_code=404, detail="Company not found")
        
    # Update fields
    update_data = company_in.model_dump(exclude_unset=True)
    for field, value in update_data.items():
        setattr(company, field, value)
        
    db.add(company)
    await db.commit()
    await db.refresh(company)
    return company
