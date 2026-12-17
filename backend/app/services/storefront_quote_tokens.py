"""Signed links for resuming a quoted storefront payment."""
import uuid
from datetime import timedelta

from fastapi import HTTPException
from jwt.exceptions import PyJWTError

from app.core import auth
from app.core.config import settings
from app.models.sale import Sale
from app.models.storefront import StorefrontOrder

def _create_shipping_quote_resume_token(
    storefront_id: uuid.UUID,
    sale_id: uuid.UUID,
    total: float,
) -> str:
    return auth.create_access_token(
        data={
            "scope": "storefront_quote_resume",
            "storefront_id": str(storefront_id),
            "sale_id": str(sale_id),
            "total_cents": int(round(total * 100)),
        },
        expires_delta=timedelta(days=7),
    )


def _validate_shipping_quote_resume_token(
    token: str | None,
    storefront_order: StorefrontOrder,
    sale: Sale,
) -> None:
    if not token:
        raise HTTPException(status_code=403, detail="Usa el enlace seguro enviado para pagar esta cotización.")
    try:
        claims = auth.jwt.decode(token, settings.SECRET_KEY, algorithms=[settings.ALGORITHM])
        valid = (
            claims.get("scope") == "storefront_quote_resume"
            and claims.get("storefront_id") == str(storefront_order.storefront_id)
            and claims.get("sale_id") == str(storefront_order.sale_id)
            and int(claims.get("total_cents", -1)) == int(round(float(sale.total or 0) * 100))
        )
    except (PyJWTError, ValueError, TypeError, AttributeError):
        valid = False
    if not valid:
        raise HTTPException(status_code=403, detail="El enlace de pago es inválido, venció o la cotización cambió.")
