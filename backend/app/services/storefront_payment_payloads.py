from __future__ import annotations

import hashlib
from typing import Any


class GatewayPayloadError(ValueError):
    """Provider checkout data cannot be built from the configured values."""


def build_sistecredito_redirect(
    *,
    configured_checkout_url: str | None,
    is_sandbox: bool,
    provider_name: str,
    return_url: str | None,
    frontend_url: str,
    configured_instructions: str | None = None,
) -> tuple[str, str]:
    checkout_url = str(configured_checkout_url or "").strip()
    instructions = None
    if not checkout_url.startswith("https://"):
        if is_sandbox:
            checkout_url = return_url or f"{frontend_url.rstrip('/')}/checkout/success"
            instructions = f"Simulación {provider_name}: agrega el checkout entregado por el proveedor para pagos reales."
        else:
            raise GatewayPayloadError(
                f"{provider_name} requires a secure checkout URL in its gateway configuration"
            )
    return checkout_url, instructions or configured_instructions or "Serás redirigido para completar el pago."


def build_mercadopago_preference(
    *,
    sale_items: list[Any],
    external_reference: str,
    customer_email: str | None,
    currency: str,
    return_url: str | None,
    notification_url: str | None = None,
    storefront_id: str | None = None,
) -> dict[str, Any]:
    preference: dict[str, Any] = {
        "items": [{
            "title": item.product.name if item.product else "Producto",
            "quantity": int(item.quantity),
            "unit_price": float(item.price),
            "currency_id": currency,
        } for item in sale_items],
        "external_reference": external_reference,
        "payer": {"email": customer_email},
        "back_urls": {"success": return_url, "pending": return_url, "failure": return_url},
        "auto_return": "approved",
    }
    configured_notification_url = str(notification_url or "").strip()
    if configured_notification_url:
        preference["notification_url"] = configured_notification_url.replace(
            "{storefront_id}", storefront_id or ""
        )
    return preference


def build_addi_application_payload(
    *,
    sale_id: str,
    amount: float,
    shipping_amount: float,
    taxes_amount: float,
    currency: str,
    sale_items: list[Any],
    document_id: str,
    phone: str,
    customer_name: str,
    customer_email: str | None,
    shipping_line1: str | None,
    shipping_city: str | None,
    shipping_country: str | None,
    callback_url: str,
    redirection_url: str,
    logo_url: str | None = None,
    safe_float: Any,
) -> dict[str, Any]:
    name_parts = [part for part in customer_name.split() if part]
    first_name = " ".join(name_parts[:2]) or customer_name
    last_name = " ".join(name_parts[2:]) or "-"
    country = (shipping_country or "CO").upper()
    city = shipping_city or "Bogotá"
    return {
        "orderId": sale_id,
        "totalAmount": f"{amount:.2f}",
        "shippingAmount": f"{safe_float(shipping_amount):.2f}",
        "totalTaxesAmount": f"{safe_float(taxes_amount):.2f}",
        "currency": currency,
        "items": [
            {
                "sku": str(item.product.sku or item.product_id) if item.product else str(item.product_id),
                "name": item.product.name if item.product else "Producto",
                "quantity": str(int(item.quantity)),
                "unitPrice": f"{safe_float(item.price):.2f}",
                "tax": "0.00",
            }
            for item in sale_items
        ],
        "client": {
            "idType": "CC",
            "idNumber": document_id,
            "firstName": first_name,
            "lastName": last_name,
            "email": customer_email,
            "cellphone": phone,
            "cellphoneCountryCode": "+57",
            "address": {"lineOne": shipping_line1, "city": city, "country": country},
        },
        "shippingAddress": {"lineOne": shipping_line1, "city": city, "country": country},
        "billingAddress": {"lineOne": shipping_line1, "city": city, "country": country},
        "allyUrlRedirection": {
            "callbackUrl": callback_url,
            "redirectionUrl": redirection_url,
            **({"logoUrl": str(logo_url)} if logo_url else {}),
        },
    }


def build_payu_checkout_payload(
    *,
    merchant_id: str,
    account_id: str,
    api_key: str,
    sale_id: str,
    amount: float,
    currency: str,
    is_sandbox: bool,
    buyer_email: str | None,
    return_url: str | None,
    frontend_url: str,
    confirmation_url: str | None = None,
    storefront_id: str | None = None,
) -> tuple[str, dict[str, Any]]:
    reference_code = f"LUMEFY-{sale_id}"
    amount_value = f"{amount:.2f}"
    signature = hashlib.md5(
        f"{api_key}~{merchant_id}~{reference_code}~{amount_value}~{currency}".encode("utf-8")
    ).hexdigest()
    checkout_url = (
        "https://sandbox.checkout.payulatam.com/ppp-web-gateway-payu/"
        if is_sandbox else "https://checkout.payulatam.com/ppp-web-gateway-payu/"
    )
    fields: dict[str, str] = {
        "merchantId": merchant_id,
        "accountId": account_id,
        "description": f"Pedido {reference_code}",
        "referenceCode": reference_code,
        "amount": amount_value,
        "tax": "0",
        "taxReturnBase": "0",
        "currency": currency,
        "signature": signature,
        "test": "1" if is_sandbox else "0",
        "buyerEmail": buyer_email or "",
        "responseUrl": return_url or f"{frontend_url.rstrip('/')}/checkout/success",
    }
    if confirmation_url:
        fields["confirmationUrl"] = confirmation_url.replace("{storefront_id}", storefront_id or "")
    return checkout_url, {"method": "POST", "action": checkout_url, "fields": fields}


def build_wompi_checkout_payload(
    *,
    currency: str,
    amount: float,
    external_reference: str,
    public_key: str | None,
    integrity_secret: str | None,
    return_url: str | None,
    configured_redirect_url: str | None,
    frontend_url: str,
    customer_email: str | None = None,
    customer_full_name: str | None = None,
    customer_phone: str | None = None,
    shipping_address: dict[str, Any] | None = None,
) -> tuple[str, dict[str, Any]]:
    if currency != "COP":
        raise GatewayPayloadError("Wompi checkout currently supports COP only")
    if not public_key or not integrity_secret:
        raise GatewayPayloadError("Wompi gateway is missing public key or integrity secret")

    amount_in_cents = int(round(amount * 100))
    signature_raw = f"{external_reference}{amount_in_cents}{currency}{integrity_secret}"
    signature = hashlib.sha256(signature_raw.encode("utf-8")).hexdigest()
    redirect_url = return_url or configured_redirect_url or f"{frontend_url.rstrip('/')}/checkout/success"
    checkout_url = "https://checkout.wompi.co/p/"
    fields: dict[str, str] = {
        "public-key": public_key,
        "currency": currency,
        "amount-in-cents": str(amount_in_cents),
        "reference": external_reference,
        "signature:integrity": signature,
        "redirect-url": redirect_url,
    }
    if customer_email:
        fields["customer-data:email"] = customer_email
    if customer_full_name:
        fields["customer-data:full-name"] = customer_full_name
    if customer_phone:
        fields["customer-data:phone-number"] = customer_phone
        fields["customer-data:phone-number-prefix"] = "+57"

    shipping = shipping_address or {}
    if shipping.get("line1"):
        fields["shipping-address:address-line-1"] = str(shipping["line1"])
    if shipping.get("country"):
        fields["shipping-address:country"] = str(shipping["country"]).upper()
    if shipping.get("city"):
        fields["shipping-address:city"] = str(shipping["city"])
    if shipping.get("state"):
        fields["shipping-address:region"] = str(shipping["state"])
    if shipping.get("phone"):
        fields["shipping-address:phone-number"] = str(shipping["phone"])
    if customer_full_name:
        fields["shipping-address:name"] = customer_full_name
    return checkout_url, {"method": "GET", "action": checkout_url, "fields": fields}
