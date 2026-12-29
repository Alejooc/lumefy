from typing import Annotated, Any, List
from uuid import UUID
from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import select, or_, String
from sqlalchemy.ext.asyncio import AsyncSession
from app.core import auth
from app.core.permissions import PermissionChecker
from app.core.database import get_db
from app.core.tenant import get_company_owned
from app.services.payment_requests import check_payment_request, remember_payment
from app.models.client import Client
from app.models.pricelist import PriceList
from app.models.user import User
from app.models.client_activity import ClientActivity, ActivityType
from app.models.sale import Sale
from app.models.account_ledger import AccountLedger, PartnerType, LedgerType
from app.schemas import client as schemas
from app.schemas import account_ledger as account_ledger_schemas
from app.schemas.sale import ClientSalesResponse
from sqlalchemy import func, desc, and_
from sqlalchemy.orm import selectinload

router = APIRouter()

def apply_client_filters(query, q: str | None, status: str | None):
    if q:
        query = query.where(or_(Client.name.ilike(f"%{q}%"), Client.tax_id.ilike(f"%{q}%"),
                                Client.email.ilike(f"%{q}%")))
    if status:
        query = query.where(Client.status == status)
    return query


async def _validate_price_list(db: AsyncSession, price_list_id: UUID | None, company_id: UUID) -> None:
    if price_list_id is not None:
        await get_company_owned(db, PriceList, price_list_id, company_id, "Lista de precios no encontrada")

@router.get("/", response_model=List[schemas.Client])
async def read_clients(
    db: AsyncSession = Depends(get_db),
    skip: int = 0,
    limit: int = 100,
    q: str = Query(None, min_length=1),
    status: str = Query(None),
    current_user: User = Depends(PermissionChecker("view_clients")),
) -> Any:
    """
    Retrieve clients.
    """
    query = select(Client).where(Client.company_id == current_user.company_id)
    
    query = apply_client_filters(query, q, status)
        
    query = query.order_by(Client.name.asc(), Client.id.asc()).offset(skip).limit(limit)
    result = await db.execute(query)
    return result.scalars().all()

@router.get("/export")
async def export_clients(
    db: AsyncSession = Depends(get_db),
    format: str = "excel",
    q: str | None = Query(None, min_length=1),
    status: str | None = Query(None),
    current_user: User = Depends(PermissionChecker("manage_clients")),
) -> Any:
    """Export clients to Excel or CSV."""
    from app.services.export_service import ExportService

    query = apply_client_filters(select(Client).where(Client.company_id == current_user.company_id), q, status)
    query = query.order_by(Client.name.asc(), Client.id.asc())
    result = await db.execute(query)
    clients = result.scalars().all()

    columns = {
        "name": "Nombre",
        "tax_id": "RUC/NIT",
        "email": "Email",
        "phone": "Teléfono",
        "address": "Dirección",
        "city": "Ciudad",
        "created_at": "Fecha Registro",
    }

    rows = []
    for c in clients:
        rows.append({
            "name": c.name or "",
            "tax_id": c.tax_id or "",
            "email": c.email or "",
            "phone": c.phone or "",
            "address": c.address or "",
            "city": getattr(c, "city", "") or "",
            "created_at": c.created_at.strftime("%Y-%m-%d") if c.created_at else "",
        })

    if format == "csv":
        return ExportService.to_csv_response(rows, columns, filename="clientes")
    return ExportService.to_excel_response(rows, columns, filename="clientes")

@router.post("/", response_model=schemas.Client)
async def create_client(
    *,
    db: AsyncSession = Depends(get_db),
    client_in: schemas.ClientCreate,
    current_user: User = Depends(PermissionChecker("manage_clients")),
) -> Any:
    """
    Create new client.
    """
    await _validate_price_list(db, client_in.price_list_id, current_user.company_id)
    client = Client(
        **client_in.model_dump(),
        company_id=current_user.company_id,
        created_by_id=current_user.id,
        updated_by_id=current_user.id
    )
    db.add(client)
    await db.commit()
    await db.refresh(client)
    return client

@router.get("/{client_id}", response_model=schemas.Client)
async def read_client(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    current_user: User = Depends(PermissionChecker("view_clients")),
) -> Any:
    """
    Get client by ID.
    """
    query = select(Client).where(
        Client.id == client_id, 
        Client.company_id == current_user.company_id
    )
    result = await db.execute(query)
    client = result.scalar_one_or_none()
    
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")

    return client

@router.put("/{client_id}", response_model=schemas.Client)
async def update_client(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    client_in: schemas.ClientUpdate,
    current_user: User = Depends(PermissionChecker("manage_clients")),
) -> Any:
    """
    Update a client.
    """
    query = select(Client).where(
        Client.id == client_id,
        Client.company_id == current_user.company_id
    )
    result = await db.execute(query)
    client = result.scalar_one_or_none()
    
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")
        
    update_data = client_in.model_dump(exclude_unset=True)
    await _validate_price_list(db, update_data.get("price_list_id"), current_user.company_id)
    for field, value in update_data.items():
        setattr(client, field, value)
        
    client.updated_by_id = current_user.id
        
    db.add(client)
    await db.commit()
    await db.refresh(client)
    return client

@router.delete("/{client_id}", response_model=schemas.Client)
async def delete_client(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    current_user: User = Depends(PermissionChecker("manage_clients")),
) -> Any:
    """
    Delete a client.
    """
    query = select(Client).where(
        Client.id == client_id,
        Client.company_id == current_user.company_id
    )
    result = await db.execute(query)
    client = result.scalar_one_or_none()
    
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")
        
    await db.delete(client)
    await db.commit()
    return client


# ──────────── CRM / Credit Features ────────────

@router.get("/{client_id}/statement", response_model=account_ledger_schemas.StatementResponse)
async def get_client_statement(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    current_user: User = Depends(PermissionChecker("view_clients")),
) -> Any:
    """Get the financial statement and ledger entries for a client."""
    from app.models.account_ledger import AccountLedger, PartnerType
    from sqlalchemy import desc

    # Verify client exists
    query = select(Client).where(Client.id == client_id, Client.company_id == current_user.company_id)
    result = await db.execute(query)
    client = result.scalar_one_or_none()
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")

    ledger_query = select(AccountLedger).where(
        AccountLedger.partner_id == client_id,
        AccountLedger.partner_type == PartnerType.CLIENT,
        AccountLedger.company_id == current_user.company_id,
    ).order_by(desc(AccountLedger.created_at))
    ledger_result = await db.execute(ledger_query)
    entries = ledger_result.scalars().all()

    return {
        "current_balance": client.current_balance,
        "credit_limit": client.credit_limit,
        "entries": entries
    }

@router.post("/{client_id}/payments", response_model=account_ledger_schemas.LedgerEntry)
async def register_client_payment(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    payment_in: account_ledger_schemas.PaymentRequest,
    current_user: User = Depends(PermissionChecker("manage_clients")),
    idempotency_key: Annotated[UUID | None, Header()] = None,
) -> Any:
    """Register a payment to lower a client's debt balance."""
    from app.models.account_ledger import AccountLedger, LedgerType, PartnerType

    operation = "client_payment"
    digest, previous = await check_payment_request(
        db, current_user.company_id, operation, idempotency_key,
        {"client_id": str(client_id), **payment_in.model_dump(mode="json")},
    )
    if previous:
        entry = await db.scalar(select(AccountLedger).where(
            AccountLedger.id == previous, AccountLedger.company_id == current_user.company_id))
        if not entry:
            raise HTTPException(status_code=409, detail="No se encontró el abono original")
        return entry

    if payment_in.amount <= 0:
        raise HTTPException(status_code=400, detail="Payment amount must be greater than 0")

    query = select(Client).where(
        Client.id == client_id, Client.company_id == current_user.company_id
    ).with_for_update().execution_options(populate_existing=True)
    result = await db.execute(query)
    client = result.scalar_one_or_none()
    
    if not client:
        raise HTTPException(status_code=404, detail="Client not found")

    if payment_in.amount > client.current_balance + 0.000001:
        raise HTTPException(status_code=400, detail="El pago supera el saldo pendiente del cliente")

    # Lower the current balance (debt)
    new_balance = client.current_balance - payment_in.amount
    client.current_balance = new_balance

    # Record ledger entry
    ledger_entry = AccountLedger(
        partner_id=client.id,
        partner_type=PartnerType.CLIENT,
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


@router.get("/{client_id}/activities", response_model=List[schemas.Activity])
async def get_client_activities(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    current_user: User = Depends(PermissionChecker("view_clients")),
) -> Any:
    """Get all activity logs for a client."""
    await get_company_owned(
        db,
        Client,
        client_id,
        current_user.company_id,
        "Client not found",
    )
    query = select(ClientActivity).where(
        ClientActivity.client_id == client_id,
        ClientActivity.company_id == current_user.company_id
    ).order_by(desc(ClientActivity.created_at))
    
    result = await db.execute(query)
    activities = result.scalars().all()
    
    # Enrich with user name (could be optimized with a join)
    enriched = []
    for a in activities:
        user_query = select(User).where(User.id == a.user_id)
        u_res = await db.execute(user_query)
        u = u_res.scalar_one_or_none()
        
        act_dict = {
            "id": a.id,
            "client_id": a.client_id,
            "user_id": a.user_id,
            "type": a.type,
            "content": a.content,
            "created_at": a.created_at,
            "user_name": u.full_name if u else "Desconocido"
        }
        enriched.append(act_dict)
        
    return enriched


@router.post("/{client_id}/activities", response_model=schemas.Activity)
async def create_client_activity(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    activity_in: schemas.ActivityCreate,
    current_user: User = Depends(PermissionChecker("manage_clients")),
) -> Any:
    """Create a new activity log (note, call, etc) for a client."""
    client = await get_company_owned(
        db,
        Client,
        client_id,
        current_user.company_id,
        "Client not found",
    )
    activity = ClientActivity(
        **activity_in.model_dump(),
        client_id=client_id,
        user_id=current_user.id,
        company_id=current_user.company_id
    )
    db.add(activity)
    
    # Update last interaction
    client.last_interaction_at = func.now()
    db.add(client)

    await db.commit()
    await db.refresh(activity)
    
    return {
        **activity.__dict__,
        "user_name": current_user.full_name
    }


@router.get("/{client_id}/stats", response_model=schemas.ClientStats)
async def get_client_stats(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    current_user: User = Depends(PermissionChecker("view_clients")),
) -> Any:
    """Get CRM statistics for a client (LTV, AOV, etc)."""
    # Total sales and count
    sales_query = select(
        func.sum(Sale.total).label("total_sales"),
        func.count(Sale.id).label("order_count"),
        func.max(Sale.created_at).label("last_sale_at")
    ).where(
        Sale.client_id == client_id,
        Sale.company_id == current_user.company_id,
        Sale.is_active == True
    )
    
    result = await db.execute(sales_query)
    stats = result.one()
    
    total_sales = float(stats.total_sales or 0)
    order_count = int(stats.order_count or 0)
    avg_value = total_sales / order_count if order_count > 0 else 0
    
    return {
        "total_sales": total_sales,
        "order_count": order_count,
        "average_order_value": avg_value,
        "last_sale_at": stats.last_sale_at
    }


@router.get("/{client_id}/timeline", response_model=List[schemas.UnifiedTimelineItem])
async def get_client_timeline(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    current_user: User = Depends(PermissionChecker("view_clients")),
) -> Any:
    """Get a unified timeline of activities and ledger movements."""
    await get_company_owned(
        db,
        Client,
        client_id,
        current_user.company_id,
        "Client not found",
    )
    timeline = []
    
    # 1. Activities
    act_query = select(ClientActivity).where(
        ClientActivity.client_id == client_id,
        ClientActivity.company_id == current_user.company_id,
    ).order_by(desc(ClientActivity.created_at)).limit(50)
    act_res = await db.execute(act_query)
    for a in act_res.scalars().all():
        timeline.append({
            "id": a.id,
            "type": "ACTIVITY",
            "category": a.type,
            "content": a.content,
            "created_at": a.created_at
        })
        
    # 2. Ledger Entries
    led_query = select(AccountLedger).where(
        AccountLedger.partner_id == client_id,
        AccountLedger.partner_type == PartnerType.CLIENT,
        AccountLedger.company_id == current_user.company_id,
    ).order_by(desc(AccountLedger.created_at)).limit(50)
    led_res = await db.execute(led_query)
    for l in led_res.scalars().all():
        timeline.append({
            "id": l.id,
            "type": "LEDGER",
            "category": l.type,
            "content": l.description or f"Movimiento de {l.type}",
            "amount": float(l.amount),
            "created_at": l.created_at
        })
        
    # Sort unified timeline
    timeline.sort(key=lambda x: x["created_at"], reverse=True)
    return timeline[:50]


@router.get("/{client_id}/sales", response_model=ClientSalesResponse)
async def get_client_sales(
    *,
    db: AsyncSession = Depends(get_db),
    client_id: UUID,
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=500),
    search: str | None = Query(None, max_length=120),
    current_user: User = Depends(PermissionChecker("view_clients")),
) -> Any:
    """Get sales history for a specific client."""
    query = select(Sale).where(
        Sale.client_id == client_id,
        Sale.company_id == current_user.company_id
    )
    if search and search.strip():
        term = search.strip()
        query = query.where(or_(Sale.id.cast(String).icontains(term, autoescape=True),
            Sale.status.cast(String).icontains(term, autoescape=True),
            Sale.origin_channel.icontains(term, autoescape=True)))
    query = query.options(
        selectinload(Sale.branch),
        selectinload(Sale.client),
        selectinload(Sale.user)
    ).order_by(desc(Sale.created_at), desc(Sale.id))
    
    # Total count for pagination
    count_query = select(func.count()).select_from(query.subquery())
    count_res = await db.execute(count_query)
    total = count_res.scalar_one()
    
    # Execution
    query = query.offset(skip).limit(limit)
    result = await db.execute(query)
    sales = result.scalars().all()
    
    return {
        "total": total,
        "items": sales
    }



