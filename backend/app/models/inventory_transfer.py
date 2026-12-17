import enum
import uuid

from sqlalchemy import DateTime, Enum, ForeignKey, Float, String
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import BaseModel


class InventoryTransferStatus(str, enum.Enum):
    DRAFT = "draft"
    IN_TRANSIT = "in_transit"
    PARTIALLY_RECEIVED = "partially_received"
    RECEIVED = "received"
    CANCELLED = "cancelled"


class InventoryTransfer(BaseModel):
    __tablename__ = "inventory_transfers"

    code: Mapped[str] = mapped_column(String(40), nullable=False)
    source_branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("branches.id"), nullable=False)
    source_warehouse_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("warehouses.id"), nullable=False)
    destination_branch_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("branches.id"), nullable=False)
    destination_warehouse_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("warehouses.id"), nullable=False)
    status: Mapped[InventoryTransferStatus] = mapped_column(Enum(InventoryTransferStatus, name="inventorytransferstatus"), default=InventoryTransferStatus.DRAFT, nullable=False)
    notes: Mapped[str | None] = mapped_column(String, nullable=True)
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    dispatched_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    received_by_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("users.id"), nullable=True)
    dispatched_at: Mapped[object | None] = mapped_column(DateTime, nullable=True)
    received_at: Mapped[object | None] = mapped_column(DateTime, nullable=True)
    cancelled_at: Mapped[object | None] = mapped_column(DateTime, nullable=True)

    lines = relationship("InventoryTransferLine", back_populates="transfer", cascade="all, delete-orphan", lazy="selectin")


class InventoryTransferLine(BaseModel):
    __tablename__ = "inventory_transfer_lines"
    transfer_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("inventory_transfers.id", ondelete="CASCADE"), nullable=False, index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("products.id"), nullable=False)
    variant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("product_variants.id", ondelete="SET NULL"), nullable=True)
    quantity: Mapped[float] = mapped_column(Float, nullable=False)
    received_quantity: Mapped[float] = mapped_column(Float, default=0, nullable=False)
    unit_cost: Mapped[float] = mapped_column(Float, default=0, nullable=False)

    transfer = relationship("InventoryTransfer", back_populates="lines")
    product = relationship("Product")
    variant = relationship("ProductVariant")
