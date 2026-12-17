from typing import Optional, List
from pydantic import BaseModel, Field
from uuid import UUID
from datetime import datetime
from enum import Enum

from app.schemas.branch import Branch
from app.schemas.product import Product
from app.schemas.product_variant import ProductVariant
from app.schemas.warehouse import Warehouse


class StockTakeStatus(str, Enum):
    IN_PROGRESS = "IN_PROGRESS"
    COMPLETED = "COMPLETED"
    CANCELLED = "CANCELLED"


# --- Item Schemas ---
class StockTakeItemBase(BaseModel):
    product_id: UUID
    variant_id: Optional[UUID] = None
    system_qty: float = 0.0
    counted_qty: Optional[float] = None
    difference: float = 0.0


class StockTakeItemCreate(BaseModel):
    product_id: UUID
    variant_id: Optional[UUID] = None
    system_qty: float = 0.0


class StockTakeItemUpdate(BaseModel):
    id: UUID
    counted_qty: Optional[float] = Field(default=None, ge=0, allow_inf_nan=False)


class StockTakeItem(StockTakeItemBase):
    id: UUID
    stock_take_id: UUID
    product: Optional[Product] = None
    variant: Optional[ProductVariant] = None

    class Config:
        from_attributes = True


# --- Stock Take Schemas ---
class StockTakeCreate(BaseModel):
    branch_id: UUID
    warehouse_id: Optional[UUID] = None
    notes: Optional[str] = None


class StockTakeCountUpdate(BaseModel):
    items: List[StockTakeItemUpdate]


class StockTakeSummary(BaseModel):
    id: UUID
    branch_id: UUID
    warehouse_id: Optional[UUID] = None
    status: StockTakeStatus
    notes: Optional[str] = None
    created_at: datetime
    branch: Optional[Branch] = None
    warehouse: Optional[Warehouse] = None
    item_count: Optional[int] = None

    class Config:
        from_attributes = True


class StockTake(BaseModel):
    id: UUID
    branch_id: UUID
    warehouse_id: Optional[UUID] = None
    user_id: Optional[UUID] = None
    status: StockTakeStatus
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    branch: Optional[Branch] = None
    warehouse: Optional[Warehouse] = None
    items: List[StockTakeItem] = []

    class Config:
        from_attributes = True
