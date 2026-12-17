"""Scoped, expiring capabilities for reading a checkout's tracking receipt."""
from datetime import timedelta
from uuid import UUID

from fastapi import HTTPException
from jwt.exceptions import PyJWTError

from app.core import auth
from app.core.config import settings


def create_purchase_tracking_token(storefront_id: UUID, sale_id: UUID) -> str:
    return auth.create_access_token(
        {"scope": "storefront_purchase_tracking", "storefront_id": str(storefront_id), "sale_id": str(sale_id)},
        expires_delta=timedelta(days=7),
    )


def verify_purchase_tracking_token(token: str, storefront_id: UUID) -> UUID:
    try:
        claims = auth.jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        if claims.get("scope") != "storefront_purchase_tracking" or claims.get("storefront_id") != str(storefront_id):
            raise ValueError("Invalid scope")
        return UUID(claims["sale_id"])
    except (PyJWTError, ValueError, TypeError, KeyError, AttributeError) as exc:
        raise HTTPException(status_code=403, detail="El comprobante de seguimiento es invalido o vencio.") from exc
