from typing import Any, Dict, List

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import String, cast, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core import auth
from app.core.database import get_db
from app.core.permissions import PermissionChecker
from app.models.client import Client
from app.models.product import Product
from app.models.sale import Sale
from app.models.user import User

router = APIRouter()


def _can_search(user: User, permission: str) -> bool:
    try:
        PermissionChecker(permission)(user)
        return True
    except HTTPException as exc:
        if exc.status_code != 403:
            raise
        return False


@router.get("", response_model=Dict[str, List[Any]])
async def global_search(
    q: str = Query(..., min_length=2, max_length=100),
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(auth.get_current_user),
):
    if not current_user.company_id:
        raise HTTPException(403, "La búsqueda requiere una empresa")
    term = q.strip()
    results = {"products": [], "clients": [], "sales": [], "users": []}
    if len(term) < 2:
        return results

    if _can_search(current_user, "view_products"):
        products = (await db.scalars(select(Product).where(
            Product.company_id == current_user.company_id, Product.is_active.is_(True),
            or_(Product.name.icontains(term, autoescape=True), Product.sku.icontains(term, autoescape=True))
        ).limit(5))).all()
        results["products"] = [{
            "id": p.id, "title": p.name, "subtitle": f"SKU: {p.sku or '-'}",
            "url": f"/products/edit/{p.id}" if _can_search(current_user, "manage_inventory") else "/products",
            "icon": "shopping-cart"
        } for p in products]

    if _can_search(current_user, "manage_clients"):
        clients = (await db.scalars(select(Client).where(
            Client.company_id == current_user.company_id, Client.is_active.is_(True),
            or_(Client.name.icontains(term, autoescape=True), Client.email.icontains(term, autoescape=True),
                Client.phone.icontains(term, autoescape=True))
        ).limit(5))).all()
        results["clients"] = [{
            "id": c.id, "title": c.name, "subtitle": c.email or "",
            "url": f"/clients/view/{c.id}", "icon": "user"
        } for c in clients]

    if _can_search(current_user, "view_sales"):
        sales = (await db.scalars(select(Sale).where(
            Sale.company_id == current_user.company_id, cast(Sale.id, String).icontains(term, autoescape=True)
        ).limit(5))).all()
        results["sales"] = [{
            "id": s.id, "title": f"Pedido #{str(s.id)[:8]}", "subtitle": str(s.status),
            "url": f"/sales/view/{s.id}", "icon": "file-text"
        } for s in sales]

    if _can_search(current_user, "manage_users"):
        users = (await db.scalars(select(User).where(
            User.company_id == current_user.company_id, User.is_superuser.is_(False),
            or_(User.full_name.icontains(term, autoescape=True), User.email.icontains(term, autoescape=True))
        ).limit(5))).all()
        results["users"] = [{
            "id": u.id, "title": u.full_name or u.email, "subtitle": u.email,
            "url": f"/users/edit/{u.id}", "icon": "team"
        } for u in users]
    return results
