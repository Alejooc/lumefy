"""Outbound URL policy for REST integrations."""

from __future__ import annotations

import ipaddress
import socket
from typing import Any, Callable
from urllib import parse as urlparse

from app.services.integration_errors import IntegrationRequestError


def validate_url_syntax(url: str) -> urlparse.SplitResult:
    parsed = urlparse.urlsplit(url)
    if parsed.scheme not in {"http", "https"} or not parsed.hostname:
        raise IntegrationRequestError("La URL debe usar http:// o https:// y contener un host válido.")
    if parsed.username or parsed.password:
        raise IntegrationRequestError("La URL no puede incluir usuario ni contraseña.")
    return parsed


def validate_outbound_url(
    url: str,
    *,
    allow_private_networks: bool,
    getaddrinfo: Callable[..., Any] | None = None,
) -> None:
    parsed = validate_url_syntax(url)
    if allow_private_networks:
        return
    resolve = getaddrinfo or socket.getaddrinfo
    try:
        addresses = resolve(
            parsed.hostname,
            parsed.port or (443 if parsed.scheme == "https" else 80),
            type=socket.SOCK_STREAM,
        )
    except socket.gaierror as exc:
        raise IntegrationRequestError("No se pudo resolver el host del origen de datos.") from exc
    if not addresses:
        raise IntegrationRequestError("El host del origen de datos no resolvió ninguna dirección.")
    for address in addresses:
        raw_ip = str(address[4][0]).split("%", 1)[0]
        try:
            resolved_ip = ipaddress.ip_address(raw_ip)
        except ValueError as exc:
            raise IntegrationRequestError("El host resolvió una dirección no válida.") from exc
        if not resolved_ip.is_global:
            raise IntegrationRequestError(
                "Por seguridad, el origen no puede apuntar a localhost ni a una red privada o reservada."
            )


def origin(parsed: urlparse.SplitResult) -> tuple[str, str, int]:
    default_port = 443 if parsed.scheme == "https" else 80
    return parsed.scheme, str(parsed.hostname).lower(), parsed.port or default_port


def url_for(
    source: Any,
    path: str | None,
    *,
    validate_syntax: Callable[[str], urlparse.SplitResult],
    get_origin: Callable[[urlparse.SplitResult], tuple[str, str, int]],
    urljoin: Callable[[str, str], str] = urlparse.urljoin,
) -> str:
    base = validate_syntax(source.base_url)
    url = urljoin(source.base_url.rstrip("/") + "/", (path or "").lstrip("/"))
    target = validate_syntax(url)
    if get_origin(base) != get_origin(target):
        raise IntegrationRequestError("Los endpoints deben permanecer en el mismo host que la URL base.")
    return url
