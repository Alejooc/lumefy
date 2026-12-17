"""Transaction-scoped replay protection using the shared request record table."""
import hashlib
import json
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.payment_request import PaymentRequestRecord


async def check_payment_request(db: AsyncSession, company_id: UUID, operation: str,
                                key: UUID | None, payload: dict) -> tuple[str | None, UUID | None]:
    if key is None:
        return None, None
    if company_id is None:
        raise HTTPException(status_code=403, detail="Selecciona una empresa")
    scope = f"{company_id}:{operation}:{key}".encode()
    lock = int.from_bytes(hashlib.sha256(scope).digest()[:8], "big", signed=True)
    await db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": lock})
    digest = hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":"),
                                       default=str).encode()).hexdigest()
    record = await db.scalar(select(PaymentRequestRecord).where(
        PaymentRequestRecord.company_id == company_id, PaymentRequestRecord.operation == operation,
        PaymentRequestRecord.key == key,
    ))
    if record and record.payload_hash != digest:
        raise HTTPException(status_code=409, detail="Este intento ya se registró con otros datos. Revisa el resultado anterior antes de continuar.")
    return digest, record.result_id if record else None


def remember_payment(db: AsyncSession, company_id: UUID, operation: str, key: UUID | None,
                     digest: str | None, result_id: UUID) -> None:
    if key is not None:
        db.add(PaymentRequestRecord(company_id=company_id, operation=operation, key=key,
                                    payload_hash=digest, result_id=result_id))
