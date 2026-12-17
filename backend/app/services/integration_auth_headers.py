from __future__ import annotations

import base64
from typing import Any


def build_auth_headers(source: Any) -> dict[str, str]:
    credentials = source.credentials or {}
    configuration = source.configuration or {}
    headers = {
        "Accept": "application/json",
        "User-Agent": "Lumefy-Integration/1.0",
    }
    auth_type = (source.auth_type or "none").lower()
    if auth_type == "bearer":
        token = credentials.get("token") or credentials.get("access_token")
        if token:
            headers["Authorization"] = f"Bearer {token}"
    elif auth_type in {"api_key", "apikey"}:
        api_key = credentials.get("api_key") or credentials.get("token")
        header_name = configuration.get("api_key_header") or "X-API-Key"
        if api_key:
            headers[str(header_name)] = str(api_key)
    elif auth_type == "custom_headers":
        custom_headers = credentials.get("headers") or {}
        if isinstance(custom_headers, dict):
            headers.update({str(key): str(value) for key, value in custom_headers.items()})
    elif auth_type == "basic":
        username = str(credentials.get("username") or "")
        password = str(credentials.get("password") or "")
        encoded = base64.b64encode(f"{username}:{password}".encode("utf-8")).decode("ascii")
        headers["Authorization"] = f"Basic {encoded}"
    return headers
