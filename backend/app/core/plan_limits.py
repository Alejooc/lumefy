"""
Plan enforcement dependency for FastAPI endpoints.

Usage:
    # Check subscription is valid (not expired)
    @router.post("/something")
    async def create_something(
        user: User = Depends(PlanLimitChecker())
    ):

    # Check a specific resource limit
    @router.post("/users")
    async def create_user(
        user: User = Depends(PlanLimitChecker(resource="users", count_model=User))
    ):
"""
from datetime import datetime, timezone
from typing import Optional, Type

from fastapi import Depends, HTTPException, status
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
import math
import re

from app.core.database import get_db
from app.core import auth
from app.models.user import User
from app.models.plan import Plan


def resource_count_statement(model: Type, company_id):
    """Build the canonical quota count for a tenant resource.

    Soft-deactivated resources inherit ``is_active`` from BaseModel and no
    longer consume an active plan slot. Install records intentionally have no
    such field and continue to count as installed apps.
    """
    statement = (
        select(func.count())
        .select_from(model)
        .where(model.company_id == company_id)
    )
    if hasattr(model, "is_active"):
        statement = statement.where(model.is_active.is_(True))
    return statement


def subscription_access_state(
    *,
    is_active: bool,
    subscription_status: str | None,
    valid_until: str | None,
    now: datetime | None = None,
) -> str:
    """Return the explicit access policy state for a tenant subscription.

    PAST_DUE is a short operational grace state only while its contracted
    expiry remains in the future. Unknown statuses and malformed dates fail
    closed so they cannot silently bypass subscription enforcement.
    """

    if not is_active:
        return "DISABLED"
    status = (subscription_status or "ACTIVE").strip().upper()
    if status not in {"ACTIVE", "PAST_DUE"}:
        return "SUSPENDED"
    if not valid_until:
        return status

    raw_expiry = str(valid_until).strip()
    try:
        expiry = datetime.fromisoformat(raw_expiry.replace("Z", "+00:00"))
    except (TypeError, ValueError):
        return "INVALID_EXPIRY"
    if expiry.tzinfo is None:
        expiry = expiry.replace(tzinfo=timezone.utc)
    if len(raw_expiry) == 10 and "T" not in raw_expiry and " " not in raw_expiry:
        expiry = expiry.replace(hour=23, minute=59, second=59, microsecond=999999)
    reference_time = now or datetime.now(timezone.utc)
    if reference_time.tzinfo is None:
        reference_time = reference_time.replace(tzinfo=timezone.utc)
    return "EXPIRED" if reference_time >= expiry else status


class PlanLimitChecker:
    """
    Dependency that:
    1. Checks if the company subscription is still valid (valid_until).
    2. Optionally checks a resource limit (e.g. max users, max products).
    """

    def __init__(self, resource: Optional[str] = None, count_model: Optional[Type] = None):
        """
        Args:
            resource: Key in Plan.limits dict, e.g. "users", "products", "branches"
            count_model: SQLAlchemy model to count for the company  (must have company_id)
        """
        self.resource = resource
        self.count_model = count_model

    async def capacity_remaining(self, user: User, db: AsyncSession) -> int | None:
        """Validate subscription and return remaining active resource slots.

        ``None`` means the resource has no configured cap. The company row is
        locked for quota resources so callers can safely create one or many
        records in the same transaction.
        """
        if user.is_superuser:
            return None
        if not user.company_id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="El usuario no tiene empresa asociada.")

        from app.models.company import Company

        company_query = select(Company).where(Company.id == user.company_id)
        if self.resource and self.count_model:
            company_query = company_query.with_for_update()
        result = await db.execute(company_query)
        company = result.scalar_one_or_none()
        if not company:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="La empresa no existe o está desactivada. Contacta soporte.",
            )

        access_state = subscription_access_state(
            is_active=bool(company.is_active),
            subscription_status=company.subscription_status,
            valid_until=company.valid_until,
        )
        if access_state == "DISABLED":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="La empresa está desactivada. Contacta soporte.")
        if access_state in {"SUSPENDED", "INVALID_EXPIRY"}:
            raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail="La suscripción de la empresa no está activa. Contacta soporte.")
        if access_state == "EXPIRED":
            raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail="Tu suscripción ha expirado. Renueva tu plan para continuar.")

        if not self.resource or not self.count_model:
            return None

        plan_result = await db.execute(
            select(Plan).where(
                func.upper(Plan.code) == (company.plan or "").strip().upper(),
                Plan.is_active.is_(True),
            )
        )
        plan = plan_result.scalar_one_or_none()
        if not plan:
            raise HTTPException(status_code=status.HTTP_402_PAYMENT_REQUIRED, detail="El plan de la empresa no está configurado. Contacta soporte.")

        max_allowed = (plan.limits or {}).get(self.resource)
        if max_allowed is None:
            return None
        # Plans are editable SaaS configuration. Fail with a useful billing error
        # instead of leaking a ValueError/500 when legacy JSON contains bad data.
        valid_integer = (
            isinstance(max_allowed, int) and not isinstance(max_allowed, bool)
        ) or (
            isinstance(max_allowed, str) and re.fullmatch(r"\d+", max_allowed.strip()) is not None
        ) or (
            isinstance(max_allowed, float) and math.isfinite(max_allowed) and max_allowed.is_integer()
        )
        if not valid_integer or int(max_allowed) < 0:
            raise HTTPException(
                status_code=status.HTTP_402_PAYMENT_REQUIRED,
                detail=f"La cuota de {self.resource} del plan está mal configurada. Contacta soporte.",
            )
        count_result = await db.execute(resource_count_statement(self.count_model, user.company_id))
        current_count = int(count_result.scalar() or 0)
        return max(0, int(max_allowed) - current_count)

    async def __call__(
        self,
        user: User = Depends(auth.get_current_user),
        db: AsyncSession = Depends(get_db),
    ) -> User:
        if self.resource and self.count_model:
            remaining = await self.capacity_remaining(user, db)
            if remaining is not None and remaining < 1:
                raise HTTPException(
                    status_code=status.HTTP_402_PAYMENT_REQUIRED,
                    detail=f"Has alcanzado el límite de {self.resource} de tu plan. Actualiza tu plan para agregar más.",
                )
        else:
            await self.capacity_remaining(user, db)

        return user
