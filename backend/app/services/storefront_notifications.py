"""Build customer payment status notifications for storefront orders."""

from __future__ import annotations

from html import escape
from typing import Any


def build_payment_status_email(storefront_order: Any) -> tuple[str, str]:
    storefront = storefront_order.storefront
    sale = storefront_order.sale
    status = (storefront_order.payment_status or "pending").lower()
    order_code = str(sale.id).split("-")[0].upper()
    if status == "approved":
        title = "Pago confirmado"
        message = "Confirmamos tu pago. Prepararemos el pedido y te avisaremos cuando avance."
    elif status == "approved_stock_unavailable":
        title = "Pago recibido; pedido en revisión"
        message = "Recibimos tu pago y el equipo revisará la disponibilidad antes de preparar el pedido."
    else:
        title = "No pudimos confirmar el pago"
        message = "El pago no se completó. Puedes intentar de nuevo con otro método de pago."
    subject = f"{storefront.name} · {title} · Pedido #{order_code}"
    html_content = f"""
    <html><body style="font-family:Arial,sans-serif;color:#1f2937">
      <div style="max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px">
        <h2 style="margin:0 0 16px">{escape(title)}</h2>
        <p>Hola {escape(storefront_order.customer_name)},</p>
        <p>{escape(message)}</p>
        <p><strong>Pedido:</strong> #{order_code}<br/><strong>Total:</strong> {escape(storefront_order.currency)} {float(sale.total):,.2f}</p>
      </div>
    </body></html>
    """
    return subject, html_content


def build_shipping_quote_email(storefront_order: Any, resume_url: str) -> tuple[str, str]:
    storefront = storefront_order.storefront
    sale = storefront_order.sale
    order_code = str(sale.id).split("-")[0].upper()
    subject = f"{storefront.name} · Envío cotizado · Pedido #{order_code}"
    html_content = f"""
    <html><body style="font-family:Arial,sans-serif;color:#1f2937">
      <div style="max-width:560px;margin:0 auto;padding:24px;border:1px solid #e5e7eb;border-radius:12px">
        <h2 style="margin:0 0 16px">Tu envío ya fue cotizado</h2>
        <p>Hola {escape(storefront_order.customer_name or "")},</p>
        <p>El costo de envío de tu pedido #{order_code} es
          <strong>{escape(storefront_order.currency)} {float(sale.shipping_cost or 0):,.2f}</strong>.</p>
        <p>El total actualizado es <strong>{escape(storefront_order.currency)} {float(sale.total or 0):,.2f}</strong>.</p>
        <p><a href="{escape(resume_url, quote=True)}" style="display:inline-block;padding:12px 18px;background:#2563eb;color:#fff;text-decoration:none;border-radius:8px">Continuar con el pago</a></p>
        <p>Este enlace estará disponible durante 7 días.</p>
      </div>
    </body></html>
    """
    return subject, html_content
