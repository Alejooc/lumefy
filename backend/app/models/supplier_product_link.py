import uuid

from sqlalchemy import Boolean, ForeignKey, Index, Integer, Numeric, String, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import BaseModel


class SupplierProductLink(BaseModel):
    """A company-scoped supplier offer for a product or one of its variants."""

    __tablename__ = "supplier_product_links"
    __table_args__ = (
        Index(
            "uq_supplier_product_link_general",
            "company_id", "supplier_id", "product_id",
            unique=True,
            postgresql_where=text("variant_id IS NULL"),
            sqlite_where=text("variant_id IS NULL"),
        ),
        Index(
            "uq_supplier_product_link_variant",
            "company_id", "supplier_id", "variant_id",
            unique=True,
            postgresql_where=text("variant_id IS NOT NULL"),
            sqlite_where=text("variant_id IS NOT NULL"),
        ),
        Index(
            "uq_supplier_product_link_preferred_general",
            "company_id", "product_id",
            unique=True,
            postgresql_where=text("variant_id IS NULL AND is_preferred = true AND is_active = true"),
            sqlite_where=text("variant_id IS NULL AND is_preferred = 1 AND is_active = 1"),
        ),
        Index(
            "uq_supplier_product_link_preferred_variant",
            "company_id", "variant_id",
            unique=True,
            postgresql_where=text("variant_id IS NOT NULL AND is_preferred = true AND is_active = true"),
            sqlite_where=text("variant_id IS NOT NULL AND is_preferred = 1 AND is_active = 1"),
        ),
    )

    company_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("companies.id"), nullable=False)
    supplier_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("suppliers.id"), nullable=False, index=True)
    product_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), ForeignKey("products.id", ondelete="CASCADE"), nullable=False, index=True)
    variant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), ForeignKey("product_variants.id", ondelete="CASCADE"), nullable=True, index=True)
    supplier_sku: Mapped[str | None] = mapped_column(String(255), nullable=True)
    external_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    unit_cost: Mapped[float | None] = mapped_column(Numeric(16, 4), nullable=True)
    currency: Mapped[str | None] = mapped_column(String(3), nullable=True)
    minimum_order_quantity: Mapped[float | None] = mapped_column(Numeric(16, 4), nullable=True)
    lead_time_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    is_preferred: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False, server_default=text("false"))
    source: Mapped[str] = mapped_column(String(24), nullable=False, default="manual", server_default="manual")

    supplier = relationship("Supplier", back_populates="product_links")
    product = relationship("Product", back_populates="supplier_links")
    variant = relationship("ProductVariant", back_populates="supplier_links")
