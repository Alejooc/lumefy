from __future__ import annotations

import json
import time
from typing import Any
from urllib import error as urlerror

from app.services.integration_errors import IntegrationRequestError


def retry_delay(
    attempt: int,
    retry_after: Any = None,
    *,
    base_seconds: float,
    max_seconds: float,
) -> float:
    """Calculate a bounded retry delay, honoring a valid Retry-After value."""
    try:
        requested = float(str(retry_after).strip()) if retry_after not in (None, "") else None
    except (TypeError, ValueError):
        requested = None
    if requested is None:
        requested = base_seconds * (2**attempt)
    return max(0.0, min(float(requested), max_seconds))


def read_limited(response: Any, *, limit: int, too_large_message: str) -> bytes:
    content_length = response.headers.get("Content-Length") if getattr(response, "headers", None) else None
    try:
        if content_length and int(content_length) > limit:
            raise IntegrationRequestError(too_large_message, 413)
    except ValueError as exc:
        raise IntegrationRequestError("El proveedor devolvió un tamaño de respuesta inválido.") from exc
    body = response.read(limit + 1)
    if len(body) > limit:
        raise IntegrationRequestError(too_large_message, 413)
    return body


def request_json_sync(
    url: str,
    headers: dict[str, str],
    *,
    method: str,
    json_body: Any,
    validate_outbound_url: Any,
    validate_url_syntax: Any,
    origin: Any,
    request_factory: Any,
    opener_factory: Any,
    redirect_handler_factory: Any,
    retry_delay_fn: Any,
    read_limited_fn: Any,
    retry_attempts: int,
    request_timeout: float,
    max_response_bytes: int,
    sleep: Any,
) -> tuple[int, Any]:
    validate_outbound_url(url)
    request_headers = dict(headers)
    request_data = None
    if json_body is not None:
        request_data = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
        request_headers.setdefault("Content-Type", "application/json")
    request = request_factory(url, headers=request_headers, data=request_data, method=method.upper())
    opener = opener_factory(redirect_handler_factory(origin(validate_url_syntax(url))))
    last_error: IntegrationRequestError | None = None
    for attempt in range(retry_attempts + 1):
        try:
            with opener.open(request, timeout=request_timeout) as response:
                status_code = int(response.getcode())
                if status_code == 429 or 500 <= status_code <= 599:
                    try:
                        detail = read_limited_fn(
                            response,
                            limit=1024,
                            too_large_message="La respuesta de error del proveedor supera el tamaño permitido.",
                        ).decode("utf-8", errors="replace")[:500]
                    except IntegrationRequestError:
                        detail = ""
                    last_error = IntegrationRequestError(
                        f"La API respondió HTTP {status_code}. {detail}".strip(), status_code
                    )
                    if attempt < retry_attempts:
                        sleep(retry_delay_fn(attempt, response.headers.get("Retry-After")))
                        continue
                    raise last_error
                body = read_limited_fn(
                    response,
                    limit=max_response_bytes,
                    too_large_message="La respuesta de la API supera el tamaño permitido.",
                ).decode("utf-8")
                try:
                    return status_code, json.loads(body) if body else {}
                except json.JSONDecodeError as exc:
                    raise IntegrationRequestError("La respuesta de la API no es JSON válido.", status_code) from exc
        except urlerror.HTTPError as exc:
            retryable = exc.code == 429 or 500 <= exc.code <= 599
            try:
                detail = exc.read(1024).decode("utf-8", errors="replace")[:500]
            except Exception:
                detail = ""
            last_error = IntegrationRequestError(
                f"La API respondió HTTP {exc.code}. {detail}".strip(), exc.code
            )
            if retryable and attempt < retry_attempts:
                sleep(retry_delay_fn(attempt, exc.headers.get("Retry-After")))
                continue
            raise last_error from exc
        except (urlerror.URLError, TimeoutError, OSError) as exc:
            last_error = IntegrationRequestError(f"No se pudo conectar con la API: {exc}")
            if attempt < retry_attempts:
                sleep(retry_delay_fn(attempt))
                continue
            raise last_error from exc
    raise last_error or IntegrationRequestError("No se pudo completar la petición al proveedor.")


def request_asset_sync(
    url: str,
    headers: dict[str, str],
    *,
    validate_outbound_url: Any,
    validate_url_syntax: Any,
    origin: Any,
    request_factory: Any,
    opener_factory: Any,
    redirect_handler_factory: Any,
    retry_delay_fn: Any,
    read_limited_fn: Any,
    retry_attempts: int,
    request_timeout: float,
    max_asset_bytes: int,
    sleep: Any,
) -> tuple[str, bytes]:
    """Download an image with the provider credentials and response limits."""
    validate_outbound_url(url)
    request_headers = dict(headers)
    request_headers["Accept"] = "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8"
    request = request_factory(url, headers=request_headers, method="GET")
    opener = opener_factory(redirect_handler_factory(origin(validate_url_syntax(url))))
    for attempt in range(retry_attempts + 1):
        try:
            with opener.open(request, timeout=request_timeout) as response:
                content_type = (response.headers.get_content_type() or "").lower()
                status_code = int(response.getcode())
                if status_code == 429 or 500 <= status_code <= 599:
                    if attempt < retry_attempts:
                        sleep(retry_delay_fn(attempt, response.headers.get("Retry-After")))
                        continue
                    raise IntegrationRequestError("El proveedor no pudo entregar la imagen.", status_code)
                if not content_type.startswith("image/"):
                    raise IntegrationRequestError("El proveedor no devolvió una imagen válida.", status_code)
                body = read_limited_fn(
                    response,
                    limit=max_asset_bytes,
                    too_large_message="La imagen del proveedor supera el tamaño permitido.",
                )
                return content_type, body
        except urlerror.HTTPError as exc:
            retryable = exc.code == 429 or 500 <= exc.code <= 599
            if retryable and attempt < retry_attempts:
                sleep(retry_delay_fn(attempt, exc.headers.get("Retry-After")))
                continue
            raise IntegrationRequestError("El proveedor no pudo entregar la imagen.", exc.code) from exc
        except (urlerror.URLError, TimeoutError, OSError) as exc:
            if attempt < retry_attempts:
                sleep(retry_delay_fn(attempt))
                continue
            raise IntegrationRequestError(f"No se pudo conectar con el proveedor de imágenes: {exc}") from exc
        except ValueError as exc:
            raise IntegrationRequestError("El proveedor devolvió un tamaño de imagen inválido.") from exc
    raise IntegrationRequestError("No se pudo completar la descarga de la imagen.")
