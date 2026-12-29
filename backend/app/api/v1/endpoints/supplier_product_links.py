from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import or_, select, update
from sqlalchemy.orm import selectinload
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.database import get_db
from app.core.permissions import PermissionChecker
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.supplier import Supplier
from app.models.supplier_product_link import SupplierProductLink
from app.models.user import User
from app.schemas.supplier_product_link import (
    SupplierProductLinkCreate,
    SupplierProductLinkRead,
    SupplierProductLinkUpdate,
)

router = APIRouter()


async def _validate_parent_scope(db: AsyncSession, company_id: UUID, product_id: UUID, supplier_id: UUID, variant_id: UUID | None) -> Product:
    product = await db.scalar(select(Product).where(Product.id == product_id, Product.company_id == company_id))
    supplier = await db.scalar(select(Supplier).where(
        Supplier.id == supplier_id, Supplier.company_id == company_id, Supplier.is_active == True
    ))
    if product is None or supplier is None:
        raise HTTPException(status_code=404, detail="Producto o proveedor no encontrado")
    if variant_id is not None:
        variant = await db.scalar(select(ProductVariant.id).where(
            ProductVariant.id == variant_id,
            ProductVariant.product_id == product_id,
            ProductVariant.company_id == company_id,
            ProductVariant.is_active.is_(True),
        ))
        if variant is None:
            raise HTTPException(status_code=404, detail="Variante no encontrada para este producto")
    return product


async def _set_preferred(db: AsyncSession, link: SupplierProductLink) -> None:
    # Clear the previous preference before flushing the new one under the unique index.
    with db.no_autoflush:
        await db.execute(
        update(SupplierProductLink)
        .where(
            SupplierProductLink.company_id == link.company_id,
            SupplierProductLink.product_id == link.product_id,
            SupplierProductLink.variant_id == link.variant_id,
            SupplierProductLink.id != link.id,
            SupplierProductLink.is_active == True,
        )
        .values(is_preferred=False)
        )
    await db.flush()
    if link.variant_id is None:
        product = await db.scalar(select(Product).where(
            Product.id == link.product_id, Product.company_id == link.company_id
        ))
        if product is not None:
            product.supplier_id = link.supplier_id


async def _promote_general_fallback(db: AsyncSession, link: SupplierProductLink) -> None:
    if link.variant_id is not None:
        return
    product = await db.scalar(select(Product).where(Product.id == link.product_id, Product.company_id == link.company_id))
    fallback = await db.scalar(select(SupplierProductLink).join(
        Supplier, Supplier.id == SupplierProductLink.supplier_id
    ).where(
        SupplierProductLink.company_id == link.company_id,
        SupplierProductLink.product_id == link.product_id,
        SupplierProductLink.variant_id.is_(None),
        SupplierProductLink.is_active == True,
        Supplier.is_active == True,
        SupplierProductLink.id != link.id,
    ).order_by(SupplierProductLink.is_preferred.desc(), SupplierProductLink.created_at).limit(1))
    if fallback:
        fallback.is_preferred = True
    if product:
        product.supplier_id = fallback.supplier_id if fallback else None


@router.get("/", response_model=list[SupplierProductLinkRead])
async def list_supplier_product_links(
    product_id: UUID | None = None,
    supplier_id: UUID | None = None,
    include_inactive: bool = False,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("view_products")),
):
    if not current_user.company_id:
        return []
    if product_id is None and supplier_id is None:
        raise HTTPException(status_code=422, detail="Indica product_id o supplier_id")
    query = select(SupplierProductLink).options(
        selectinload(SupplierProductLink.product), selectinload(SupplierProductLink.variant)
    ).where(SupplierProductLink.company_id == current_user.company_id)
    if product_id is not None:
        query = query.where(SupplierProductLink.product_id == product_id)
    if supplier_id is not None:
        query = query.where(SupplierProductLink.supplier_id == supplier_id)
    if not include_inactive:
        query = query.where(SupplierProductLink.is_active == True)
    if search and search.strip():
        term = search.strip()
        query = query.where(or_(SupplierProductLink.supplier_sku.icontains(term, autoescape=True),
            SupplierProductLink.product.has(or_(Product.name.icontains(term, autoescape=True), Product.sku.icontains(term, autoescape=True))),
            SupplierProductLink.variant.has(or_(ProductVariant.name.icontains(term, autoescape=True), ProductVariant.sku.icontains(term, autoescape=True)))))
    query = query.order_by(SupplierProductLink.product_id, SupplierProductLink.variant_id, SupplierProductLink.is_preferred.desc(), SupplierProductLink.created_at, SupplierProductLink.id).offset(skip)
    if limit is not None:
        query = query.limit(limit)
    result = await db.execute(query)
    rows = result.scalars().all()
    return [
        SupplierProductLinkRead.model_validate(link).model_copy(update={
            "product_name": link.product.name if link.product else None,
            "variant_name": link.variant.name if link.variant else None,
        })
        for link in rows
    ]


@router.post("/", response_model=SupplierProductLinkRead, status_code=201)
async def create_supplier_product_link(
    payload: SupplierProductLinkCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
):
    company_id = current_user.company_id
    if not company_id:
        raise HTTPException(status_code=403, detail="Se requiere una empresa activa")
    if payload.unit_cost is not None and not payload.currency:
        raise HTTPException(status_code=422, detail="Indica la moneda de la oferta cuando se informa un costo")
    product = await _validate_parent_scope(db, company_id, payload.product_id, payload.supplier_id, payload.variant_id)
    await db.execute(select(Product.id).where(Product.id == product.id, Product.company_id == company_id).with_for_update())
    link = SupplierProductLink(id=uuid4(), company_id=company_id, source="manual", **payload.model_dump())
    db.add(link)
    try:
        if link.is_preferred:
            await _set_preferred(db, link)
        await db.commit()
        await db.refresh(link)
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="Ya existe una referencia de este proveedor para el producto o variante") from exc
    return link


@router.patch("/{link_id}", response_model=SupplierProductLinkRead)
async def update_supplier_product_link(
    link_id: UUID,
    payload: SupplierProductLinkUpdate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
):
    link = await db.scalar(select(SupplierProductLink).where(
        SupplierProductLink.id == link_id,
        SupplierProductLink.company_id == current_user.company_id,
    )) if current_user.company_id else None
    if link is None:
        raise HTTPException(status_code=404, detail="Referencia de proveedor no encontrada")
    await db.execute(select(Product.id).where(Product.id == link.product_id,
        Product.company_id == link.company_id).with_for_update())
    await db.refresh(link)
    if payload.expected_updated_at and payload.expected_updated_at.replace(tzinfo=None) != link.updated_at.replace(tzinfo=None):
        raise HTTPException(status_code=409, detail="La oferta cambió. Recarga antes de guardar.")
    if ("unit_cost" in payload.model_fields_set or "currency" in payload.model_fields_set):
        cost = payload.unit_cost if "unit_cost" in payload.model_fields_set else link.unit_cost
        currency = payload.currency if "currency" in payload.model_fields_set else link.currency
        if cost is not None and not currency:
            raise HTTPException(status_code=422, detail="Indica la moneda de la oferta cuando se informa un costo")
    for field, value in payload.model_dump(exclude_unset=True, exclude={'expected_updated_at'}).items():
        setattr(link, field, value)
    if payload.is_active is True:
        supplier_is_active = await db.scalar(select(Supplier.id).where(
            Supplier.id == link.supplier_id,
            Supplier.company_id == link.company_id,
            Supplier.is_active == True,
        ))
        if supplier_is_active is None:
            await db.rollback()
            raise HTTPException(status_code=409, detail="Activa primero el proveedor de esta referencia")
    try:
        if link.is_active and link.is_preferred:
            await _set_preferred(db, link)
        elif link.variant_id is None and (payload.is_preferred is False or payload.is_active is False):
            link.is_preferred = False
            await _promote_general_fallback(db, link)
        await db.commit()
        await db.refresh(link)
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(status_code=409, detail="La oferta entra en conflicto con una referencia existente") from exc
    return link


@router.delete("/{link_id}", status_code=204)
async def delete_supplier_product_link(
    link_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("manage_inventory")),
):
    link = await db.scalar(select(SupplierProductLink).where(
        SupplierProductLink.id == link_id,
        SupplierProductLink.company_id == current_user.company_id,
    )) if current_user.company_id else None
    if link is None:
        raise HTTPException(status_code=404, detail="Referencia de proveedor no encontrada")
    if link.variant_id is None:
        product = await db.scalar(select(Product).where(Product.id == link.product_id, Product.company_id == link.company_id))
        if product and product.supplier_id == link.supplier_id:
            fallback = await db.scalar(select(SupplierProductLink).where(
                SupplierProductLink.company_id == link.company_id,
                SupplierProductLink.product_id == link.product_id,
                SupplierProductLink.variant_id.is_(None),
                SupplierProductLink.is_active == True,
                SupplierProductLink.id != link.id,
            ).order_by(SupplierProductLink.is_preferred.desc(), SupplierProductLink.created_at).limit(1))
            product.supplier_id = fallback.supplier_id if fallback else None
            if fallback:
                fallback.is_preferred = True
    await db.delete(link)
    await db.commit()
