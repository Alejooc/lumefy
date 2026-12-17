"""Separate verified monthly receipts from payments awaiting review."""
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.saas_billing import SaaSBillingRecord as Billing


async def saas_collections(db: AsyncSession, now: datetime | None = None) -> dict:
    now = (now or datetime.now(timezone.utc)).astimezone(timezone.utc)
    start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    end = start.replace(year=start.year + 1, month=1) if start.month == 12 else start.replace(month=start.month + 1)

    async def totals(*conditions):
        rows = (await db.execute(select(Billing.currency, func.sum(Billing.amount))
                                 .where(*conditions).group_by(Billing.currency))).all()
        return {currency: str(amount) for currency, amount in rows}

    return {
        "period_start": start.isoformat(), "period_end": end.isoformat(),
        "received_by_currency": await totals(Billing.status == "PAID", Billing.verified_at.is_not(None),
                                              Billing.paid_at >= start, Billing.paid_at < end),
        "pending_review_by_currency": await totals(Billing.status == "PENDING"),
    }
