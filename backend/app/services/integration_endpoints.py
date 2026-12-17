"""Resolve provider endpoint configuration with legacy compatibility defaults."""

from __future__ import annotations

from typing import Any


def endpoint_config(source: Any, entity: str) -> dict[str, Any]:
    configuration = source.configuration or {}
    endpoints = configuration.get("endpoints") or {}
    endpoint = endpoints.get(entity) or configuration.get(f"{entity}_endpoint") or {}
    if isinstance(endpoint, str):
        return {"path": endpoint}
    if isinstance(endpoint, dict) and endpoint:
        return endpoint
    # Legacy ElegantHome sources predate configurable order endpoints.
    if entity == "orders" and source.provider_key == "eleganthome":
        return {
            "path": "/api/external/orders",
            "data_path": "data",
            "pagination": {
                "enabled": True,
                "type": "page",
                "page_param": "page",
                "per_page_param": "per_page",
                "per_page": 20,
                "start_page": 1,
                "max_pages": 1000,
                "last_page_path": "pagination.pages",
                "total_path": "pagination.total",
            },
            "detail_path": "/api/external/orders/{id}",
            "detail_data_path": "data",
            "id_path": "id",
        }
    return endpoint if isinstance(endpoint, dict) else {}
