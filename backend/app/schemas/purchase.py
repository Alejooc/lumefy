from pydantic import BaseModel, Field
from uuid import UUID
from typing import Optional, List
from datetime import date, datetime
from app.models.purchase import PurchaseStatus
from app.schemas.supplier import Supplier
from app.schemas.branch import Branch
from app.schemas.product import Product
from app.schemas.product_variant import ProductVariant

class PurchaseOrderItemBase(BaseModel):
    product_id: UUID
    variant_id: Optional[UUID] = None
    quantity: float
    unit_cost: float

class PurchaseOrderItemCreate(PurchaseOrderItemBase):
    quantity: float = Field(gt=0, allow_inf_nan=False)
    unit_cost: float = Field(ge=0, allow_inf_nan=False)

class ReceiveItemInput(BaseModel):
    item_id: UUID
    qty_received: float = Field(gt=0, allow_inf_nan=False)
    lot_number: Optional[str] = None
    serial_numbers: Optional[List[str]] = None
    expiry_date: Optional[date] = None

class PurchaseOrderItem(PurchaseOrderItemBase):
    id: UUID
    purchase_id: UUID
    subtotal: float
    received_qty: float = 0.0
    returned_qty: float = 0.0
    product: Optional[Product] = None
    variant: Optional[ProductVariant] = None

    class Config:
        from_attributes = True

class ReceiveInput(BaseModel):
    items: List[ReceiveItemInput]

class ReturnItemInput(BaseModel):
    item_id: UUID
    qty_returned: float = Field(gt=0, allow_inf_nan=False)
    lot_number: Optional[str] = None
    serial_numbers: Optional[List[str]] = None

class PurchaseReturnInput(BaseModel):
    items: List[ReturnItemInput]
    reason: str = Field(min_length=3, max_length=500)

class PurchaseOrderBase(BaseModel):
    supplier_id: Optional[UUID] = None
    branch_id: Optional[UUID] = None
    notes: Optional[str] = None
    expected_date: Optional[datetime] = None
    order_date: Optional[datetime] = None
    reference_number: Optional[str] = None

class PurchaseOrderCreate(PurchaseOrderBase):
    payment_method: Optional[str] = "CASH"
    items: List[PurchaseOrderItemCreate] = []

class PurchaseOrderUpdate(BaseModel):
    supplier_id: Optional[UUID] = None
    branch_id: Optional[UUID] = None
    notes: Optional[str] = None
    expected_date: Optional[datetime] = None
    status: Optional[PurchaseStatus] = None
    payment_method: Optional[str] = None

class PurchaseOrder(PurchaseOrderBase):
    id: UUID
    status: PurchaseStatus
    payment_method: str
    total_amount: float
    order_date: datetime
    reference_number: Optional[str] = None
    created_at: datetime
    company_id: Optional[UUID] = None
    user_id: Optional[UUID] = None
    items: List[PurchaseOrderItem] = []
    supplier: Optional[Supplier] = None
    branch: Optional[Branch] = None

    class Config:
        from_attributes = True

class PurchaseOrderSummary(PurchaseOrderBase):
    id: UUID
    status: PurchaseStatus
    total_amount: float
    created_at: datetime
    company_id: Optional[UUID] = None
    user_id: Optional[UUID] = None
    supplier: Optional[Supplier] = None
    branch: Optional[Branch] = None

    class Config:
        from_attributes = True
