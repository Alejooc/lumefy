"""Prepare public payment handoffs that do not call a provider API."""

from __future__ import annotations

from typing import Any
from urllib.parse import quote

from app.services.storefront_whatsapp import build_whatsapp_order_message


class PaymentFlowError(ValueError):
    """A local payment handoff is missing required configuration."""


_SANDBOX_INSTRUCTIONS = {
    "payu": "Simulación PayU: configura merchant ID, account ID y API key para enviar pagos reales.",
    "mercadopago": "Simulación Mercado Pago: configura el access token para crear preferencias reales.",
    "addi": "Simulación Addi: configura Client ID, Client secret y callback para iniciar un crédito real.",
}


def build_sandbox_checkout_fallback(
    provider: str,
    return_url: str | None,
    frontend_url: str,
) -> tuple[str, str]:
    instructions = _SANDBOX_INSTRUCTIONS.get(provider)
    if not instructions:
        raise PaymentFlowError(f"No sandbox fallback is available for provider: {provider}")
    checkout_url = return_url or f"{frontend_url.rstrip('/')}/checkout/success"
    return checkout_url, instructions


def prepare_local_payment_flow(
    provider: str,
    extra_config: dict[str, Any],
    storefront: Any,
    storefront_order: Any,
    sale: Any,
    display_name: str,
) -> tuple[str | None, str | None]:
    """Return checkout URL and customer instructions for manual/COD/WhatsApp."""
    if provider == "manual_transfer":
        return None, extra_config.get("instructions") or "Use bank transfer and validate payment manually."
    if provider == "cod":
        return None, extra_config.get("instructions") or "Paga al recibir tu pedido en la entrega."
    if provider == "whatsapp":
        number = "".join(char for char in str(extra_config.get("whatsapp_number") or "") if char.isdigit())
        if len(number) < 8:
            raise PaymentFlowError("WhatsApp requires a valid number in the gateway configuration")
        message = build_whatsapp_order_message(storefront, storefront_order, sale, display_name)
        return (
            f"https://wa.me/{number}?text={quote(message, safe='')}",
            extra_config.get("instructions") or "Te llevaremos a WhatsApp para confirmar tu pedido.",
        )
    raise PaymentFlowError(f"Unsupported local payment provider: {provider}")
