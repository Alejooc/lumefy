"""Validation rules for the public storefront checkout details."""

from __future__ import annotations


def checkout_details_error(
    *,
    customer_name: str,
    customer_email: str,
    address_line1: str,
    payment_provider: str,
    account_required: bool,
    account_email: str | None,
    phone_required: bool,
    customer_phone: str | None,
) -> str | None:
    """Return the first checkout detail error, preserving the API's message order."""
    if not customer_name:
        return "Customer full name is required"
    if not customer_email:
        return "Customer email is required"
    if not address_line1:
        return "Shipping address is required"
    if not payment_provider:
        return "Payment provider is required"
    if account_required and not account_email:
        return "Inicia sesión o crea una cuenta para completar esta compra"
    if account_email and account_email.lower() != customer_email:
        return "El correo del checkout debe coincidir con tu cuenta"
    if phone_required and not customer_phone:
        return "Este checkout requiere un teléfono de contacto"
    return None
