from typing import List, Literal, Optional
from pydantic import BaseModel, Field, field_validator
from uuid import UUID
from datetime import datetime
from enum import Enum


class ReturnStatus(str, Enum):
    PENDING = "PENDING"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class ReturnType(str, Enum):
    PARTIAL = "PARTIAL"
    TOTAL = "TOTAL"


# --- Create ---
class ReturnItemCreate(BaseModel):
    sale_item_id: UUID
    quantity: float = Field(gt=0, allow_inf_nan=False)


class ReturnOrderCreate(BaseModel):
    sale_id: UUID
    reason: str = Field(min_length=3, max_length=500)
    notes: Optional[str] = None
    items: List[ReturnItemCreate] = Field(min_length=1)

    @field_validator("reason", mode="before")
    @classmethod
    def trim_reason(cls, value):
        return value.strip() if isinstance(value, str) else value


class RefundConfirmation(BaseModel):
    """Manual refund confirmation; automatic provider refunds are not implied."""

    method: Literal["MANUAL"] = "MANUAL"
    reference: str
    notes: Optional[str] = None


# --- Response ---
from app.schemas.product import Product
from app.schemas.user import User


class ReturnItemResponse(BaseModel):
    id: UUID
    sale_item_id: UUID
    product_id: UUID
    quantity_returned: float
    unit_price: float
    subtotal: float
    product: Optional[Product] = None

    class Config:
        from_attributes = True


class ReturnOrderResponse(BaseModel):
    id: UUID
    sale_id: UUID
    created_by: UUID
    return_type: str
    status: str
    reason: Optional[str] = None
    total_refund: float
    notes: Optional[str] = None
    refund_status: str = "NOT_REQUIRED"
    refund_method: Optional[str] = None
    refund_reference: Optional[str] = None
    refund_processed_at: Optional[datetime] = None
    refund_processed_by: Optional[UUID] = None
    created_at: datetime
    approved_at: Optional[datetime] = None
    items: List[ReturnItemResponse] = []
    creator: Optional[User] = None
    approver: Optional[User] = None

    class Config:
        from_attributes = True
