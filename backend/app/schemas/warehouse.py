from typing import Optional
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator


class WarehouseBase(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    branch_id: UUID
    name: str = Field(min_length=2, max_length=100)
    code: str = Field(min_length=1, max_length=40)
    is_default: bool = False
    allows_ecommerce: bool = True


class WarehouseCreate(WarehouseBase):
    pass


class WarehouseUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: Optional[str] = Field(default=None, min_length=2, max_length=100)
    code: Optional[str] = Field(default=None, min_length=1, max_length=40)
    is_default: Optional[bool] = None
    allows_ecommerce: Optional[bool] = None

    @model_validator(mode="after")
    def reject_null_fields(self):
        if any(getattr(self, field) is None for field in self.model_fields_set):
            raise ValueError("Los campos de bodega no admiten valores nulos")
        return self


class Warehouse(WarehouseBase):
    id: UUID
    company_id: Optional[UUID] = None
    is_active: bool

    class Config:
        from_attributes = True
