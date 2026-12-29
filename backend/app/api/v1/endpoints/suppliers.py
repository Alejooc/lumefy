from typing import Annotated, Any, List
from uuid import UUID
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from app.core import auth
from app.core.database import get_db
from app.models.supplier import Supplier
from app.models.pricelist import PriceList, PriceListType
from app.models.user import User
from app.core.permissions import PermissionChecker
from app.core.audit import log_activity
from app.services.payment_requests import check_payment_request, remember_payment
from app.schemas import supplier as schemas
from app.schemas import account_ledger as account_ledger_schemas

router = APIRouter()


async def _validate_supplier_price_list(db: AsyncSession, company_id: UUID, price_list_id: UUID | None) -> None:
    if price_list_id is None:
        return
    price_list = await db.scalar(select(PriceList.id).where(
        PriceList.id == price_list_id,
        PriceList.company_id == company_id,
        PriceList.type == PriceListType.PURCHASE,
        PriceList.active == True,
    ))
    if price_list is None:
        raise HTTPException(status_code=404, detail="Lista de costos no encontrada")

@router.get("/", response_model=List[schemas.Supplier])
@router.get("", response_model=List[schemas.Supplier], include_in_schema=False)
async def read_suppliers(
    db: AsyncSession = Depends(get_db),
    skip: int = 0,
    limit: int = 100,
    search: str | None = None,
    current_user: User = Depends(PermissionChecker("view_products")), # Using view_products for now
) -> Any:
    """
    Retrieve suppliers.
    """
    query = select(Supplier).where(Supplier.company_id == current_user.company_id)
    if search and search.strip():
        term = f"%{search.strip()}%"
        query = query.where(or_(Supplier.name.ilike(term), Supplier.email.ilike(term),
                                Supplier.tax_id.ilike(term), Supplier.external_id.ilike(term)))
    query = query.order_by(Supplier.name, Supplier.id).offset(max(skip, 0)).limit(min(max(limit, 1), 200))
    result = await db.execute(query)
    return result.scalars().all()

@router.get("/{supplier_id}", response_model=schemas.Supplier)
async def read_supplier(
    supplier_id: UUID,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(PermissionChecker("view_products")),
) -> Supplier:
    if not current_user.company_id:
        raise HTTPException(status_code=404, detail="Proveedor no encontrado")
    supplier = await db.scalar(select(Supplier).where(
        Supplier.id == supplier_id,
        Supplier.company_id == current_user.company_id,
    ))
    if supplier is None:
        raise HTTPException(status_code=404, detail="Proveedor no encontrado")
    return supplier


@router.post("/", response_model=schemas.Supplier)
@router.post("", response_model=schemas.Supplier, include_in_schema=False)
async def create_supplier(
    *,
    db: AsyncSession = Depends(get_db),
    supplier_in: schemas.SupplierCreate,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """
    Create new supplier.
    """
    await _validate_supplier_price_list(db, current_user.company_id, supplier_in.price_list_id)
    supplier = Supplier(**supplier_in.model_dump(), company_id=current_user.company_id)
    db.add(supplier)
    await db.commit()
    await db.refresh(supplier)
    
    await log_activity(db, "CREATE", "Supplier", supplier.id, current_user.id, current_user.company_id, supplier_in.model_dump())
    
    return supplier

@router.put("/{supplier_id}", response_model=schemas.Supplier)
async def update_supplier(
    *,
    db: AsyncSession = Depends(get_db),
    supplier_id: UUID,
    supplier_in: schemas.SupplierUpdate,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """
    Update a supplier.
    """
    result = await db.execute(select(Supplier).where(Supplier.id == supplier_id, Supplier.company_id == current_user.company_id))
    supplier = result.scalars().first()
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    update_data = supplier_in.model_dump(exclude_unset=True)
    await _validate_supplier_price_list(db, current_user.company_id, update_data.get("price_list_id"))
    for field, value in update_data.items():
        setattr(supplier, field, value)
        
    db.add(supplier)
    await db.commit()
    await db.refresh(supplier)
    
    await log_activity(db, "UPDATE", "Supplier", supplier.id, current_user.id, current_user.company_id, update_data)
    
    return supplier

@router.delete("/{supplier_id}", response_model=schemas.Supplier)
async def delete_supplier(
    *,
    db: AsyncSession = Depends(get_db),
    supplier_id: UUID,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """
    Delete a supplier.
    """
    result = await db.execute(select(Supplier).where(Supplier.id == supplier_id, Supplier.company_id == current_user.company_id))
    supplier = result.scalars().first()
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")
        
    await db.delete(supplier)
    await db.commit()
    
    await log_activity(db, "DELETE", "Supplier", supplier_id, current_user.id, current_user.company_id)
    
    return supplier


# ──────────── CRM / Credit Features ────────────

@router.get("/{supplier_id}/statement", response_model=account_ledger_schemas.StatementResponse)
async def get_supplier_statement(
    *,
    db: AsyncSession = Depends(get_db),
    supplier_id: UUID,
    skip: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int | None, Query(ge=1, le=200)] = None,
    search: Annotated[str | None, Query(max_length=120)] = None,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
) -> Any:
    """Get the financial statement and ledger entries for a supplier."""
    from app.models.account_ledger import AccountLedger, PartnerType
    from sqlalchemy import desc

    # Verify supplier exists
    query = select(Supplier).where(Supplier.id == supplier_id, Supplier.company_id == current_user.company_id)
    result = await db.execute(query)
    supplier = result.scalar_one_or_none()
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    ledger_query = select(AccountLedger).where(
        AccountLedger.company_id == current_user.company_id,
        AccountLedger.partner_id == supplier_id,
        AccountLedger.partner_type == PartnerType.SUPPLIER
    )
    if search and search.strip():
        term = search.strip()
        ledger_query = ledger_query.where(or_(AccountLedger.description.icontains(term, autoescape=True),
                                              AccountLedger.reference_id.icontains(term, autoescape=True)))
    ledger_query = ledger_query.order_by(desc(AccountLedger.created_at), desc(AccountLedger.id)).offset(skip)
    if limit is not None:
        ledger_query = ledger_query.limit(limit)
    ledger_result = await db.execute(ledger_query)
    entries = ledger_result.scalars().all()

    return {
        "current_balance": supplier.current_balance,
        "credit_limit": supplier.credit_limit,
        "entries": entries
    }

@router.post("/{supplier_id}/payments", response_model=account_ledger_schemas.LedgerEntry)
async def register_supplier_payment(
    *,
    db: AsyncSession = Depends(get_db),
    supplier_id: UUID,
    payment_in: account_ledger_schemas.PaymentRequest,
    current_user: User = Depends(PermissionChecker("manage_inventory")),
    idempotency_key: Annotated[UUID | None, Header()] = None,
) -> Any:
    """Register a payment to lower the debt balance with a supplier."""
    from app.models.account_ledger import AccountLedger, LedgerType, PartnerType

    operation = "supplier_payment"
    digest, previous = await check_payment_request(
        db, current_user.company_id, operation, idempotency_key,
        {"supplier_id": str(supplier_id), **payment_in.model_dump(mode="json")},
    )
    if previous:
        entry = await db.scalar(select(AccountLedger).where(
            AccountLedger.id == previous, AccountLedger.company_id == current_user.company_id))
        if not entry:
            raise HTTPException(status_code=409, detail="No se encontró el abono original")
        return entry

    if payment_in.amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than 0")

    query = select(Supplier).where(
        Supplier.id == supplier_id, Supplier.company_id == current_user.company_id
    ).with_for_update().execution_options(populate_existing=True)
    result = await db.execute(query)
    supplier = result.scalar_one_or_none()
    
    if not supplier:
        raise HTTPException(status_code=404, detail="Supplier not found")

    if payment_in.amount > supplier.current_balance + 0.000001:
        raise HTTPException(status_code=400, detail="El pago supera el saldo pendiente con el proveedor")

    # Lower the current balance (debt we owe)
    new_balance = supplier.current_balance - payment_in.amount
    supplier.current_balance = new_balance

    # Record ledger entry
    ledger_entry = AccountLedger(
        partner_id=supplier.id,
        partner_type=PartnerType.SUPPLIER,
        type=LedgerType.PAYMENT,
        amount=payment_in.amount,
        balance_after=new_balance,
        reference_id=payment_in.reference_id,
        description=payment_in.description,
        company_id=current_user.company_id,
        created_by_id=current_user.id,
    )
    db.add(ledger_entry)
    if idempotency_key:
        await db.flush()
        remember_payment(db, current_user.company_id, operation, idempotency_key, digest, ledger_entry.id)
    await db.commit()
    await db.refresh(ledger_entry)

    return ledger_entry

