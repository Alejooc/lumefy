from uuid import UUID

from sqlalchemy import Index, String
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import BaseModel


class PaymentRequestRecord(BaseModel):
    __tablename__ = "payment_request_records"
    __table_args__ = (Index("uq_payment_request_scope", "company_id", "operation", "key", unique=True),)

    operation: Mapped[str] = mapped_column(String(40), nullable=False)
    key: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    result_id: Mapped[UUID] = mapped_column(PGUUID(as_uuid=True), nullable=False)
