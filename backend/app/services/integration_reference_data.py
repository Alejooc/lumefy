"""Resolve provider catalog categories, brands, units and suppliers."""

from __future__ import annotations

import uuid
from typing import Any, Callable

from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.brand import Brand
from app.models.category import Category
from app.models.integration import IntegrationRecordLink, IntegrationSource
from app.models.supplier import Supplier
from app.models.unit_of_measure import UnitOfMeasure

async def sync_category(
    db: AsyncSession, source: IntegrationSource, name: str | None, *,
    as_text: Callable[..., str | None],
) -> uuid.UUID | None:
    normalized = as_text(name, "name", "title", "label") or ""
    if not normalized:
        return None
    result = await db.execute(
        select(Category).where(
            Category.company_id == source.company_id,
            Category.is_active.is_(True),
            Category.name.ilike(normalized),
        ).limit(1)
    )
    category = result.scalars().first()
    if not category:
        category = Category(id=uuid.uuid4(), company_id=source.company_id, name=normalized)
        db.add(category)
        await db.flush()
    return category.id


async def sync_brand(
    db: AsyncSession,
    source: IntegrationSource,
    external_id: Any = None,
    name: Any = None,
    *,
    as_text: Callable[..., str | None],
) -> Brand | None:
    """Resolve a brand by connection-specific external identity or legacy name."""

    normalized_external_id = as_text(external_id, "id", "code", "value")
    normalized_name = as_text(name, "name", "title", "label", "value")
    if not normalized_name and normalized_external_id:
        normalized_name = f"Marca {normalized_external_id}"
    if not normalized_name:
        return None

    link: IntegrationRecordLink | None = None
    brand: Brand | None = None
    if normalized_external_id:
        link = await db.scalar(select(IntegrationRecordLink).where(
            IntegrationRecordLink.source_id == source.id,
            IntegrationRecordLink.entity_type == "brand",
            IntegrationRecordLink.external_id == normalized_external_id,
        ))
        if link and link.local_brand_id:
            brand = await db.scalar(select(Brand).where(
                Brand.id == link.local_brand_id, Brand.company_id == source.company_id
            ))
    else:
        result = await db.execute(
            select(Brand).where(
                Brand.company_id == source.company_id,
                func.lower(func.trim(Brand.name)) == normalized_name.casefold(),
            ).limit(1)
        )
        brand = result.scalars().first()
    if brand:
        # A previously archived brand should become usable again when the
        # provider sends it in an authoritative catalog sync.
        if not brand.is_active:
            brand.is_active = True
    else:
        brand = Brand(id=uuid.uuid4(), company_id=source.company_id, name=normalized_name)
        db.add(brand)
        await db.flush()
    if normalized_external_id:
        if link is None:
            link = IntegrationRecordLink(
                source_id=source.id, entity_type="brand", external_id=normalized_external_id,
                local_brand_id=brand.id, company_id=source.company_id,
            )
            db.add(link)
        else:
            link.local_brand_id = brand.id
    return brand


async def sync_unit_of_measure(
    db: AsyncSession,
    source: IntegrationSource,
    name: Any = None,
    *,
    as_text: Callable[..., str | None],
) -> UnitOfMeasure | None:
    """Resolve or create a tenant-scoped unit of measure by name/abbreviation."""

    normalized = as_text(name, "name", "title", "label", "value", "code")
    if not normalized or normalized.isdigit():
        return None
    result = await db.execute(
        select(UnitOfMeasure).where(
            UnitOfMeasure.company_id == source.company_id,
            UnitOfMeasure.is_active.is_(True),
            or_(
                func.lower(func.trim(UnitOfMeasure.name)) == normalized.casefold(),
                func.lower(func.trim(UnitOfMeasure.abbreviation)) == normalized.casefold(),
            ),
        ).limit(1)
    )
    unit = result.scalars().first()
    if unit:
        return unit

    unit = UnitOfMeasure(
        id=uuid.uuid4(),
        company_id=source.company_id,
        name=normalized,
        abbreviation=normalized[:10],
    )
    db.add(unit)
    await db.flush()
    return unit


async def sync_supplier(
    db: AsyncSession,
    source: IntegrationSource,
    external_id: Any = None,
    name: Any = None,
    *,
    as_text: Callable[..., str | None],
) -> Supplier | None:
    """Resolve an external supplier and create it when the catalog introduces it.

    External IDs are the primary key for homologation. A normalized name is a
    fallback for older sources that do not provide an ID. The lookup is scoped
    to the tenant so suppliers are never shared between companies.
    """
    normalized_external_id = as_text(external_id, "id", "code", "value")
    normalized_name = as_text(name, "name", "title", "label", "value")
    if not normalized_external_id and not normalized_name:
        return None

    supplier: Supplier | None = None
    link: IntegrationRecordLink | None = None
    if normalized_external_id:
        link = await db.scalar(select(IntegrationRecordLink).where(
            IntegrationRecordLink.source_id == source.id,
            IntegrationRecordLink.entity_type == "supplier",
            IntegrationRecordLink.external_id == normalized_external_id,
        ))
        if link and link.local_supplier_id:
            supplier = await db.scalar(select(Supplier).where(
                Supplier.id == link.local_supplier_id,
                Supplier.company_id == source.company_id,
            ))
        # Existing ElegantHome links used the company supplier external_id.
        # Preserve that lookup only for the legacy adapter, then record the
        # explicit source-scoped identity for subsequent runs.
        if supplier is None and getattr(source, "provider_key", None) == "eleganthome":
            result = await db.execute(select(Supplier).where(
                Supplier.company_id == source.company_id,
                Supplier.external_id == normalized_external_id,
            ).limit(1))
            supplier = result.scalars().first()

    if not supplier and normalized_name and not normalized_external_id:
        result = await db.execute(
            select(Supplier).where(
                Supplier.company_id == source.company_id,
                func.lower(func.trim(Supplier.name)) == normalized_name.casefold(),
            ).limit(1)
        )
        supplier = result.scalars().first()

    if supplier:
        if normalized_external_id and getattr(source, "provider_key", None) == "eleganthome" and not supplier.external_id:
            supplier.external_id = normalized_external_id
        if normalized_name and not supplier.name:
            supplier.name = normalized_name
    else:
        supplier = Supplier(
            id=uuid.uuid4(),
            company_id=source.company_id,
            external_id=normalized_external_id if getattr(source, "provider_key", None) == "eleganthome" else None,
            name=normalized_name or f"Proveedor {normalized_external_id}",
        )
        db.add(supplier)
        await db.flush()

    # Persist the source-scoped identity for newly created suppliers and for
    # suppliers adopted from the legacy ElegantHome external_id field.
    if normalized_external_id:
        if link is None:
            link = IntegrationRecordLink(
                source_id=source.id, entity_type="supplier", external_id=normalized_external_id,
                local_supplier_id=supplier.id, company_id=source.company_id,
            )
            db.add(link)
        else:
            link.local_supplier_id = supplier.id
    return supplier
