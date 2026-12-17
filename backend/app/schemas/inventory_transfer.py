from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, Field, model_validator

from app.models.inventory_transfer import InventoryTransferStatus


class InventoryTransferLineInput(BaseModel):
    product_id: UUID
    variant_id: UUID | None = None
    quantity: float = Field(gt=0)


class InventoryTransferCreate(BaseModel):
    source_branch_id: UUID
    source_warehouse_id: UUID
    destination_branch_id: UUID
    destination_warehouse_id: UUID
    notes: str | None = None
    lines: list[InventoryTransferLineInput] = Field(min_length=1)

    @model_validator(mode="after")
    def distinct_endpoints(self):
        if self.source_warehouse_id == self.destination_warehouse_id:
            raise ValueError("Las bodegas de origen y destino deben ser distintas")
        identities = [(line.product_id, line.variant_id) for line in self.lines]
        if len(set(identities)) != len(identities):
            raise ValueError("No repitas el mismo producto/variante en el traslado")
        return self


class InventoryTransferReceiveLine(BaseModel):
    line_id: UUID
    quantity: float = Field(gt=0)


class InventoryTransferReceive(BaseModel):
    lines: list[InventoryTransferReceiveLine] = Field(min_length=1)


class InventoryTransferLineOut(BaseModel):
    id: UUID
    product_id: UUID
    variant_id: UUID | None
    quantity: float
    received_quantity: float
    unit_cost: float
    product_name: str | None = None
    variant_name: str | None = None

    class Config:
        from_attributes = True


class InventoryTransferOut(BaseModel):
    id: UUID
    code: str
    source_branch_id: UUID
    source_warehouse_id: UUID
    destination_branch_id: UUID
    destination_warehouse_id: UUID
    source_branch_name: str | None = None
    source_warehouse_name: str | None = None
    destination_branch_name: str | None = None
    destination_warehouse_name: str | None = None
    status: InventoryTransferStatus
    notes: str | None
    lines: list[InventoryTransferLineOut]
    created_at: datetime

    class Config:
        from_attributes = True
