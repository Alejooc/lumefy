from typing import Any, Mapping
import base64
import hashlib
import hmac
import json
import math
import time

from app.models.integration import IntegrationSource
from app.services.integration_errors import IntegrationRequestError
from app.services.integration_paths import _value

MAX_WEBHOOK_BODY_BYTES = 1024 * 1024


def _webhook_config(source: IntegrationSource) -> dict[str, Any]:
    """Normalize the optional inbound webhook configuration."""

    raw = (getattr(source, "configuration", None) or {}).get("webhook") or {}
    if not isinstance(raw, dict) or raw.get("enabled") is not True:
        return {"enabled": False}

    def text_value(key: str, fallback: str, limit: int = 120) -> str:
        value = str(raw.get(key) or fallback).strip()
        return value[:limit]

    try:
        tolerance = int(raw.get("timestamp_tolerance_seconds") or 300)
    except (TypeError, ValueError) as exc:
        raise IntegrationRequestError(
            "La tolerancia de timestamp del webhook debe ser un número entero.",
            status_code=422,
        ) from exc
    sync_type = str(raw.get("default_sync_type") or "INVENTORY").strip().upper()
    if sync_type not in {"CATALOG", "INVENTORY", "FULL"}:
        raise IntegrationRequestError(
            "El tipo de sincronización del webhook debe ser CATALOG, INVENTORY o FULL.",
            status_code=422,
        )
    encoding = str(raw.get("signature_encoding") or "hex").strip().lower()
    if encoding not in {"hex", "base64"}:
        raise IntegrationRequestError(
            "La codificación de firma del webhook debe ser hex o base64.",
            status_code=422,
        )
    event_map = raw.get("sync_by_event") or {}
    if not isinstance(event_map, dict):
        raise IntegrationRequestError("sync_by_event debe ser un objeto de eventos.", status_code=422)
    normalized_event_map: dict[str, str] = {}
    for event_name, mapped_type in event_map.items():
        mapped_sync_type = str(mapped_type or "").strip().upper()
        if mapped_sync_type not in {"CATALOG", "INVENTORY", "FULL"}:
            raise IntegrationRequestError(
                f"El evento {event_name} tiene un tipo de sincronización inválido.",
                status_code=422,
            )
        normalized_event_map[str(event_name).strip()[:120]] = mapped_sync_type
    return {
        "enabled": True,
        "signature_header": text_value("signature_header", "X-Webhook-Signature"),
        "signature_encoding": encoding,
        "timestamp_header": text_value("timestamp_header", ""),
        "timestamp_tolerance_seconds": min(86400, max(0, tolerance)),
        "event_id_header": text_value("event_id_header", "X-Event-Id"),
        "event_id_path": text_value("event_id_path", "id"),
        "event_type_header": text_value("event_type_header", "X-Event-Type"),
        "event_type_path": text_value("event_type_path", "type"),
        "default_sync_type": sync_type,
        "sync_by_event": normalized_event_map,
    }


def _webhook_secret(source: IntegrationSource) -> str:
    credentials = getattr(source, "credentials", None) or {}
    for key in ("webhook_secret", "events_secret", "signing_secret", "secret"):
        value = str(credentials.get(key) or "").strip()
        if value:
            return value
    raise IntegrationRequestError(
        "Configura un secreto webhook antes de recibir eventos.",
        status_code=503,
    )


def _header_value(headers: Mapping[str, str], name: str) -> str | None:
    wanted = name.lower()
    for key, value in headers.items():
        if str(key).lower() == wanted:
            text = str(value).strip()
            return text or None
    return None


def verify_webhook_event(
    source: IntegrationSource,
    body: bytes,
    headers: Mapping[str, str],
) -> dict[str, Any]:
    """Verify and classify one provider webhook without touching the database."""

    if len(body) > MAX_WEBHOOK_BODY_BYTES:
        raise IntegrationRequestError("El webhook supera el tamaño máximo permitido.", status_code=413)
    config = _webhook_config(source)
    if not config.get("enabled"):
        raise IntegrationRequestError("El webhook no está habilitado para este origen.", status_code=404)

    signature = _header_value(headers, config["signature_header"])
    if not signature:
        raise IntegrationRequestError("Falta la firma del webhook.", status_code=401)
    timestamp = _header_value(headers, config["timestamp_header"]) if config["timestamp_header"] else None
    if config["timestamp_header"] and not timestamp:
        raise IntegrationRequestError("Falta el timestamp del webhook.", status_code=401)
    if timestamp:
        try:
            timestamp_seconds = float(timestamp)
        except (TypeError, ValueError) as exc:
            raise IntegrationRequestError("El timestamp del webhook no es válido.", status_code=401) from exc
        if not math.isfinite(timestamp_seconds):
            raise IntegrationRequestError("El timestamp del webhook no es válido.", status_code=401)
        if abs(time.time() - timestamp_seconds) > config["timestamp_tolerance_seconds"]:
            raise IntegrationRequestError("El timestamp del webhook está fuera de tolerancia.", status_code=401)

    digest = hmac.new(_webhook_secret(source).encode("utf-8"), body, hashlib.sha256).digest()
    expected = (
        base64.b64encode(digest).decode("ascii")
        if config["signature_encoding"] == "base64"
        else digest.hex()
    )
    supplied = signature.split("=", 1)[1] if "=" in signature and signature.split("=", 1)[0].lower() in {"sha256", "v1"} else signature
    if config["signature_encoding"] == "hex":
        supplied = supplied.lower()
    if not hmac.compare_digest(supplied.encode("utf-8"), expected.encode("ascii")):
        raise IntegrationRequestError("La firma del webhook no es válida.", status_code=401)

    try:
        payload = json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise IntegrationRequestError("El webhook debe contener un JSON válido.", status_code=400) from exc
    if not isinstance(payload, dict):
        raise IntegrationRequestError("El webhook debe contener un objeto JSON.", status_code=400)

    event_id = _header_value(headers, config["event_id_header"])
    if not event_id:
        payload_event_id = _value(payload, config["event_id_path"])
        event_id = str(payload_event_id).strip() if payload_event_id not in (None, "") else None
    if event_id:
        event_id = event_id[:255]
    payload_hash = hashlib.sha256(body).hexdigest()
    if event_id:
        event_key = event_id if len(event_id) <= 240 else hashlib.sha256(event_id.encode("utf-8")).hexdigest()
    else:
        event_key = f"sha256:{payload_hash}:{timestamp or ''}"[:255]

    event_type = _header_value(headers, config["event_type_header"])
    if not event_type:
        payload_event_type = _value(payload, config["event_type_path"])
        event_type = str(payload_event_type).strip() if payload_event_type not in (None, "") else "unknown"
    event_type = event_type[:120]
    sync_type = config["sync_by_event"].get(event_type, config["default_sync_type"])
    return {
        "event_key": event_key,
        "event_id": event_id,
        "event_type": event_type,
        "sync_type": sync_type,
        "payload_hash": payload_hash,
    }
