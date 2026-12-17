"""Shared payment-pending expiry policy for storefront orders."""

from datetime import datetime, timedelta, timezone


# Pending payment is not the same as an abandoned order for every method.
# Cash-on-delivery remains valid through fulfillment, while online providers
# get a bounded reservation window. These defaults are intentionally explicit
# until each provider's settlement SLA is configured per storefront.
PAYMENT_PENDING_TTL = {
    "wompi": timedelta(hours=2),
    "payu": timedelta(hours=2),
    "mercadopago": timedelta(hours=2),
    "addi": timedelta(hours=24),
    "sistecredito": timedelta(hours=24),
    "manual_transfer": timedelta(hours=48),
    "whatsapp": timedelta(hours=48),
    "cod": timedelta(days=30),
}
DEFAULT_PAYMENT_PENDING_TTL = timedelta(hours=2)

PAID_PAYMENT_STATUSES = {"approved", "approved_partial"}
REJECTED_PAYMENT_STATUSES = {"declined", "rejected", "cancelled", "expired", "error", "voided"}


def should_ignore_payment_status_update(current: str | None, received: str | None) -> bool:
    """Prevent out-of-order provider events from reopening terminal payments.

    An approval is final. Failed/expired payments remain final and any later
    approval must go through reconciliation. ``approved_stock_unavailable``
    may be retried by a fresh approved event so inventory can be reconciled.
    """
    current_status = (current or "").strip().lower()
    received_status = (received or "").strip().lower()
    if not current_status or current_status == received_status:
        return False
    if current_status in PAID_PAYMENT_STATUSES:
        return True
    if current_status in REJECTED_PAYMENT_STATUSES:
        return True
    if current_status == "approved_stock_unavailable" and received_status != "approved":
        return True
    return False


def describe_ignored_payment_status_update(
    current: str | None,
    received: str | None,
    *,
    provider_label: str = "El proveedor",
) -> dict[str, str | bool]:
    """Build the shared audit copy for an out-of-order payment event."""
    current_status = (current or "").strip().lower()
    received_status = (received or "").strip().lower()
    needs_reconciliation = (
        current_status in REJECTED_PAYMENT_STATUSES
        and received_status in {"approved", "approved_partial"}
    )
    return {
        "needs_reconciliation": needs_reconciliation,
        "title": (
            "Pago posterior requiere conciliación"
            if needs_reconciliation
            else "Actualización de pago ignorada"
        ),
        "description": (
            f"{provider_label} aprobó un pedido cuyo pago ya había terminado; requiere conciliación manual."
            if needs_reconciliation
            else "Se ignoró un evento fuera de orden para conservar el estado final del pago."
        ),
    }


def payment_pending_ttl(provider: str | None) -> timedelta:
    return PAYMENT_PENDING_TTL.get((provider or "").strip().lower(), DEFAULT_PAYMENT_PENDING_TTL)


def payment_pending_deadline(
    provider: str | None,
    *,
    created_at: datetime | None = None,
) -> datetime:
    base = created_at or datetime.now(timezone.utc)
    if base.tzinfo is None:
        base = base.replace(tzinfo=timezone.utc)
    else:
        base = base.astimezone(timezone.utc)
    return base + payment_pending_ttl(provider)
