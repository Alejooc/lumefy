from datetime import datetime
from uuid import UUID
import re

from pydantic import BaseModel, ConfigDict, Field, field_validator


class SupplierProductLinkFields(BaseModel):
    supplier_id: UUID
    product_id: UUID
    variant_id: UUID | None = None
    supplier_sku: str | None = Field(default=None, max_length=255)
    external_id: str | None = Field(default=None, max_length=255)
    unit_cost: float | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    minimum_order_quantity: float | None = Field(default=None, ge=0)
    lead_time_days: int | None = Field(default=None, ge=0)
    is_preferred: bool = False

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        normalized = value.strip().upper() if value else value
        if normalized is not None and not re.fullmatch(r"[A-Z]{3}", normalized):
            raise ValueError("Usa un código de moneda de tres letras")
        return normalized


class SupplierProductLinkCreate(SupplierProductLinkFields):
    pass


class SupplierProductLinkUpdate(BaseModel):
    expected_updated_at: datetime | None = None
    supplier_sku: str | None = Field(default=None, max_length=255)
    external_id: str | None = Field(default=None, max_length=255)
    unit_cost: float | None = Field(default=None, ge=0)
    currency: str | None = Field(default=None, min_length=3, max_length=3)
    minimum_order_quantity: float | None = Field(default=None, ge=0)
    lead_time_days: int | None = Field(default=None, ge=0)
    is_preferred: bool | None = None
    is_active: bool | None = None

    @field_validator("currency")
    @classmethod
    def normalize_currency(cls, value: str | None) -> str | None:
        normalized = value.strip().upper() if value else value
        if normalized is not None and not re.fullmatch(r"[A-Z]{3}", normalized):
            raise ValueError("Usa un código de moneda de tres letras")
        return normalized


class SupplierProductLinkRead(SupplierProductLinkFields):
    id: UUID
    company_id: UUID
    source: str
    is_active: bool
    created_at: datetime
    updated_at: datetime
    product_name: str | None = None
    variant_name: str | None = None
    model_config = ConfigDict(from_attributes=True)
