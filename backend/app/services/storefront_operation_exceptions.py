from __future__ import annotations

from typing import Any


def select_late_payment_approval_events(
    audit_rows: list[Any], known_sales: set[str]
) -> list[tuple[Any, dict[str, Any], dict[str, Any], str, str]]:
    """Select recent approved callbacks not already represented by another alert."""
    selected = []
    for event in audit_rows:
        details = event.details or {}
        metadata = details.get("metadata") or {}
        received = str(metadata.get("received") or "").lower()
        if received not in {"approved", "approved_partial"} or not event.entity_id:
            continue
        sale_id = str(event.entity_id)
        if sale_id in known_sales:
            continue
        selected.append((event, details, metadata, received, sale_id))
    return selected


def build_storefront_order_exception(order: Any, sale_status: Any, sale_total: Any) -> dict[str, Any]:
    """Project a blocked or unquoted storefront order into the panel alert contract."""
    stock_blocked = (order.payment_status or "").lower() == "approved_stock_unavailable"
    return {
        "kind": "PAYMENT_STOCK_REVIEW" if stock_blocked else "SHIPPING_QUOTE_REQUIRED",
        "title": "Pago aprobado sin stock disponible" if stock_blocked else "Cotizar envío pendiente",
        "detail": (
            "El pago fue aprobado pero no se pudo reservar inventario. Revisa el pedido antes de despachar."
            if stock_blocked else "El pedido requiere cotización de envío antes de completar el checkout."
        ),
        "sale_id": str(order.sale_id),
        "payment_status": order.payment_status,
        "sale_status": sale_status.value if hasattr(sale_status, "value") else str(sale_status),
        "amount": float(sale_total or 0),
        "created_at": order.created_at.isoformat() if order.created_at else None,
        "route": f"/sales/view/{order.sale_id}",
    }


def build_late_payment_approval_exception(
    event: Any,
    details: dict[str, Any],
    metadata: dict[str, Any],
    received_status: str,
    sale_id: str,
) -> dict[str, Any]:
    """Project a durable late-payment audit event into the panel alert contract."""
    return {
        "kind": "LATE_PAYMENT_APPROVAL",
        "title": "Pago tardío requiere conciliación",
        "detail": "El proveedor aprobó el pago después de que el pedido expiró o se canceló. Verifica la transacción con el proveedor y decide manualmente el tratamiento del pedido; el sistema no reabre ni reembolsa automáticamente.",
        "sale_id": sale_id,
        "payment_status": str(metadata.get("current") or "unknown"),
        "sale_status": None,
        "amount": None,
        "provider": details.get("provider"),
        "transaction_reference": details.get("reference"),
        "received_status": received_status,
        "audit_event_id": str(event.id) if getattr(event, "id", None) else None,
        "manual_resolution_required": True,
        "created_at": event.created_at.isoformat() if event.created_at else None,
        "route": f"/sales/view/{sale_id}",
    }


def build_integration_failure_exception(run: Any, source_name: str) -> dict[str, Any]:
    """Project an unrecovered failed synchronization into the panel alert contract."""
    return {
        "kind": "INTEGRATION_SYNC_FAILED",
        "title": f"Sincronización {run.sync_type.lower()} fallida",
        "detail": run.error_message or "Revisa el detalle de la sincronización y vuelve a intentarla.",
        "source_name": source_name,
        "created_at": run.created_at.isoformat() if run.created_at else None,
        "route": "/integrations",
    }
