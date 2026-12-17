from sqlalchemy import ForeignKey, Index, JSON, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import BaseModel


class POSCheckoutRequest(BaseModel):
    __tablename__ = "pos_checkout_requests"
    __table_args__ = (Index("uq_pos_checkout_request_company_key", "company_id", "idempotency_key", unique=True),)

    idempotency_key: Mapped[UUID] = mapped_column(UUID(as_uuid=True), nullable=False)
    payload_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    sale_id: Mapped[UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("sales.id"), nullable=True)
    response_payload: Mapped[dict | None] = mapped_column(JSON, nullable=True)
