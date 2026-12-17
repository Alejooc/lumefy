from typing import Any
from decimal import Decimal, InvalidOperation
import base64
import hashlib
import hmac
from fastapi import HTTPException


def _safe_string(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def _format_payu_confirmation_amount(value: Any) -> str:
    """Match PayU's confirmation-signature amount formatting exactly."""
    try:
        amount = Decimal(str(value))
        if not amount.is_finite() or amount < 0:
            raise InvalidOperation
        amount = amount.quantize(Decimal("0.01"))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise HTTPException(status_code=400, detail="Invalid PayU confirmation amount") from exc
    return f"{amount:.1f}" if amount == amount.quantize(Decimal("1")) else f"{amount:.2f}"


def _has_valid_payu_confirmation_signature(payload: dict[str, Any], api_key: str | None) -> bool:
    """Validate PayU's MD5 confirmation signature before touching an order."""
    if not api_key:
        return False
    merchant_id = _safe_string(payload.get("merchant_id"))
    reference_sale = _safe_string(payload.get("reference_sale"))
    currency = _safe_string(payload.get("currency"))
    state_pol = _safe_string(payload.get("state_pol"))
    received_signature = _safe_string(payload.get("sign"))
    if not all((merchant_id, reference_sale, currency, state_pol, received_signature)):
        return False
    try:
        amount = _format_payu_confirmation_amount(payload.get("value"))
    except HTTPException:
        return False
    raw = f"{api_key}~{merchant_id}~{reference_sale}~{amount}~{currency}~{state_pol}"
    expected_signature = hashlib.md5(raw.encode("utf-8")).hexdigest()
    return hmac.compare_digest(expected_signature.encode("ascii"), received_signature.lower().encode("utf-8"))


def _has_valid_mercadopago_webhook_signature(
    payload: dict[str, Any],
    signature_header: str | None,
    request_id: str | None,
    secret: str | None,
) -> bool:
    """Validate Mercado Pago's HMAC notification manifest when a secret is configured."""
    if not secret or not signature_header or not request_id:
        return False
    parts: dict[str, str] = {}
    for item in signature_header.split(","):
        key, separator, value = item.strip().partition("=")
        if separator and key and value:
            parts[key.strip()] = value.strip()
    timestamp = parts.get("ts")
    received_signature = parts.get("v1")
    data = payload.get("data") or {}
    payment_id = _safe_string(data.get("id") if isinstance(data, dict) else None)
    if not timestamp or not received_signature or not payment_id:
        return False
    manifest = f"id:{payment_id};request-id:{request_id};ts:{timestamp};"
    expected_signature = hmac.new(secret.encode("utf-8"), manifest.encode("utf-8"), hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected_signature.encode("ascii"), received_signature.lower().encode("utf-8"))


def _has_valid_basic_auth(
    authorization: str | None,
    username: str | None,
    password: str | None,
) -> bool:
    if not authorization or not username or not password:
        return False
    expected = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
    return hmac.compare_digest(authorization.encode("utf-8"), f"Basic {expected}".encode("ascii"))



def _read_wompi_event_property(data: dict[str, Any], path: str) -> Any:
    """Read a dynamic Wompi signature property relative to the event data."""
    current: Any = data
    parts = [part for part in (path or "").split(".") if part]
    if parts and parts[0] == "data":
        parts = parts[1:]
    for part in parts:
        if not isinstance(current, dict) or part not in current:
            return None
        current = current[part]
    return current


def _has_valid_wompi_event_signature(
    event: dict[str, Any],
    events_secret: str | None,
    provided_checksum: str | None = None,
) -> bool:
    """Validate Wompi's dynamic SHA256 event checksum without fixed fields."""
    signature = event.get("signature") if isinstance(event.get("signature"), dict) else {}
    properties = signature.get("properties") if isinstance(signature.get("properties"), list) else []
    checksum = provided_checksum or signature.get("checksum")
    timestamp = event.get("timestamp")
    if not events_secret or not properties or not checksum or timestamp is None:
        return False

    values: list[str] = []
    data = event.get("data") if isinstance(event.get("data"), dict) else {}
    for property_path in properties:
        value = _read_wompi_event_property(data, str(property_path))
        if value is None:
            return False
        values.append(str(value))
    expected = hashlib.sha256(("".join(values) + str(timestamp) + events_secret).encode("utf-8")).hexdigest()
    return hmac.compare_digest(expected.encode("ascii"), str(checksum).strip().lower().encode("utf-8"))
