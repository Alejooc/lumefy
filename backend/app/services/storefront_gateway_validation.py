from math import isfinite

from fastapi import HTTPException

from app.models.storefront import StorePaymentGateway

ADDI_MINIMUM_AMOUNT_COP = 50_000

SUPPORTED_PUBLIC_PAYMENT_PROVIDERS = {
    "wompi", "payu", "mercadopago", "addi", "sistecredito",
    "whatsapp", "cod", "manual_transfer",
}

def _gateway_checkout_flow(provider: str, extra_config: dict | None = None) -> str:
    if provider in {"manual_transfer", "cod"}:
        return "manual"
    if provider == "whatsapp":
        return "whatsapp"
    if provider == "wompi":
        return "form_redirect"
    return "external_redirect"


def _validate_payment_gateway_provider(provider: str) -> str:
    normalized = (provider or "").strip().lower()
    if normalized not in SUPPORTED_PUBLIC_PAYMENT_PROVIDERS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported payment provider.",
        )
    return normalized


def _validate_addi_checkout_amount(currency: str, amount: float) -> None:
    normalized_currency = (currency or "").strip().upper()
    if normalized_currency != "COP":
        raise HTTPException(status_code=400, detail="Addi checkout only supports COP")
    if not isfinite(amount) or amount < ADDI_MINIMUM_AMOUNT_COP:
        raise HTTPException(
            status_code=400,
            detail="Para pagar con Addi, el monto mínimo de la compra es de $50.000 COP",
        )


def _validate_gateway_checkout_configuration(gateway: StorePaymentGateway) -> None:
    """Fail before creating an order when an enabled provider is incomplete."""
    config = gateway.extra_config or {}
    if gateway.provider == "whatsapp":
        number = "".join(char for char in str(config.get("whatsapp_number") or "") if char.isdigit())
        if len(number) < 8:
            raise HTTPException(status_code=400, detail="Configura el número de WhatsApp antes de activar esta forma de pago")
    elif gateway.provider == "addi":
        has_credentials = bool(gateway.public_key and gateway.secret_key_encrypted)
        if has_credentials:
            required = ("callback_url", "callback_username", "callback_password")
            if not all(str(config.get(key) or "").strip() for key in required):
                raise HTTPException(
                    status_code=400,
                    detail="Configura callback URL y credenciales de notificación de Addi antes de activarla",
                )
        elif not gateway.is_sandbox:
            raise HTTPException(
                status_code=400,
                detail="Configura Client ID y Client secret de Addi antes de activar esta forma de pago",
            )
    elif gateway.provider == "sistecredito":
        if not str(config.get("checkout_url") or "").strip().startswith("https://"):
            if gateway.is_sandbox:
                return
            raise HTTPException(
                status_code=400,
                detail=f"Configura la URL segura de checkout de {gateway.display_name} antes de activarla",
            )
