from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field, field_validator, model_validator
from uuid import UUID
from datetime import datetime
from app.schemas.product import Product
from app.schemas.user import User
from app.schemas.branch import Branch
from app.schemas.client import Client # Added Import
from app.schemas.product_variant import ProductVariant


def normalize_sale_instant(value: datetime) -> datetime:
    """Interpret legacy naive sale timestamps as UTC; preserve aware instants."""
    if isinstance(value, datetime) and value.tzinfo is None:
        from datetime import timezone
        return value.replace(tzinfo=timezone.utc)
    return value

# --- Payment Schemas ---
class PaymentBase(BaseModel):
    method: str
    amount: float
    reference: Optional[str] = None

class PaymentCreate(PaymentBase):
    pass

class Payment(PaymentBase):
    id: UUID
    sale_id: UUID
    
    class Config:
        from_attributes = True

# --- SaleItem Schemas ---
class SaleItemBase(BaseModel):
    product_id: UUID
    variant_id: Optional[UUID] = None
    quantity: float = Field(gt=0, allow_inf_nan=False)
    price: float = Field(ge=0, allow_inf_nan=False)
    discount: float = Field(default=0.0, ge=0, allow_inf_nan=False)

    @model_validator(mode="after")
    def discount_within_line_amount(self):
        if self.discount > self.quantity * self.price:
            raise ValueError("El descuento no puede superar el valor del artículo")
        return self

class SaleItemCreate(SaleItemBase):
    pass # total calculated by backend

class SaleItem(SaleItemBase):
    id: UUID
    sale_id: UUID
    total: float
    quantity_picked: float = 0.0
    product: Optional[Product] = None
    variant: Optional[ProductVariant] = None
    
    class Config:
        from_attributes = True

# --- Sale Schemas ---
class SaleBase(BaseModel):
    branch_id: UUID
    client_id: Optional[UUID] = None
    price_list_id: Optional[UUID] = None
    payment_method: Optional[str] = None
    notes: Optional[str] = None
    shipping_address: Optional[str] = None
    valid_until: Optional[datetime] = None

class SaleCreate(SaleBase):
    items: List[SaleItemCreate]
    payments: Optional[List[PaymentCreate]] = [] # Optional for Quotes/Orders
    status: Optional[str] = "DRAFT"
    # user_id comes from token

class SaleUpdate(SaleBase):
    items: List[SaleItemCreate]
    expected_updated_at: Optional[datetime] = None

class SaleInventoryAvailability(BaseModel):
    branch_id: UUID
    warehouse_id: Optional[UUID] = None
    warehouse_name: Optional[str] = None
    product_id: UUID
    variant_id: Optional[UUID] = None
    track_inventory: bool
    available_quantity: Optional[float] = None
    state: str

class SalePricePreviewItem(BaseModel):
    product_id: UUID
    variant_id: Optional[UUID] = None
    price: float

class SalePricePreviewRequest(BaseModel):
    client_id: Optional[UUID] = None
    items: List[SaleItemCreate]

class SalePricePreviewResponse(BaseModel):
    price_list_id: Optional[UUID] = None
    items: List[SalePricePreviewItem]

class Sale(SaleBase):
    id: UUID
    user_id: UUID
    origin_channel: Optional[str] = None
    integration_source_id: Optional[UUID] = None
    status: str
    subtotal: float
    tax: float
    discount: float
    shipping_cost: float
    total: float
    payment_provider: Optional[str] = None
    payment_status: Optional[str] = None
    payment_pending_until: Optional[datetime] = None
    shipping_city: Optional[str] = None
    shipping_state: Optional[str] = None
    shipping_country: Optional[str] = None
    shipping_postal_code: Optional[str] = None
    shipping_method_name: Optional[str] = None
    shipping_rule_name: Optional[str] = None
    shipping_weight: Optional[float] = None
    shipping_quote_required: bool = False
    created_at: datetime
    updated_at: datetime
    
    # Delivery fields
    delivered_at: Optional[datetime] = None
    delivery_notes: Optional[str] = None
    delivery_evidence_url: Optional[str] = None
    completed_at: Optional[datetime] = None
    
    items: List[SaleItem] = []
    payments: List[Payment] = []
    user: Optional[User] = None
    branch: Optional[Branch] = None
    client: Optional[Client] = None
    
    class Config:
        from_attributes = True

    @field_validator("created_at", "updated_at", mode="before")
    @classmethod
    def legacy_sale_timestamps_are_utc(cls, value: datetime) -> datetime:
        # BaseModel historically stored datetime.utcnow() in timestamp-without-time-zone
        # columns. Preserve those instants explicitly instead of letting browsers treat
        # the serialized value as local wall time.
        return normalize_sale_instant(value)


class SaleTimelineEvent(BaseModel):
    id: UUID
    event_type: str
    title: str
    description: Optional[str] = None
    status: str = "info"
    provider: Optional[str] = None
    reference: Optional[str] = None
    metadata: Dict[str, Any] = Field(default_factory=dict)
    actor_type: str = "system"
    created_at: datetime

    @field_validator("created_at", mode="before")
    @classmethod
    def legacy_timeline_timestamp_is_utc(cls, value: datetime) -> datetime:
        return normalize_sale_instant(value)

class SaleSummary(SaleBase):
    id: UUID
    user_id: UUID
    origin_channel: Optional[str] = None
    integration_source_id: Optional[UUID] = None
    storefront_id: Optional[UUID] = None
    storefront_name: Optional[str] = None
    storefront_customer_name: Optional[str] = None
    storefront_customer_email: Optional[str] = None
    status: str
    subtotal: float
    tax: float
    discount: float
    shipping_cost: float
    total: float
    payment_provider: Optional[str] = None
    payment_status: Optional[str] = None
    payment_pending_until: Optional[datetime] = None
    shipping_city: Optional[str] = None
    shipping_state: Optional[str] = None
    shipping_country: Optional[str] = None
    shipping_postal_code: Optional[str] = None
    shipping_method_name: Optional[str] = None
    shipping_rule_name: Optional[str] = None
    shipping_weight: Optional[float] = None
    shipping_quote_required: bool = False
    created_at: datetime
    updated_at: datetime
    delivered_at: Optional[datetime] = None
    completed_at: Optional[datetime] = None
    
    user: Optional[User] = None
    branch: Optional[Branch] = None
    client: Optional[Client] = None
    
    class Config:
        from_attributes = True

    @field_validator("created_at", "updated_at", mode="before")
    @classmethod
    def legacy_summary_timestamps_are_utc(cls, value: datetime) -> datetime:
        return normalize_sale_instant(value)

# --- Delivery Confirmation ---
class DeliveryConfirmation(BaseModel):
    notes: Optional[str] = None
    evidence_url: Optional[str] = None

class ClientSalesResponse(BaseModel):
    total: int
    items: List[SaleSummary]
