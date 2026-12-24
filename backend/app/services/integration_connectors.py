"""Versioned connector contract metadata shared by source setup and validation."""

from dataclasses import asdict, dataclass


@dataclass(frozen=True)
class ConnectorDefinition:
    provider_key: str
    name: str
    version: str
    source_type: str
    auth_types: tuple[str, ...]
    capabilities: tuple[str, ...]
    app_slug: str | None = None
    configurable_endpoints: bool = True
    entities: tuple[str, ...] = ("catalog", "inventory", "orders")
    endpoint_templates: dict[str, str] | None = None
    pagination_modes: tuple[str, ...] = ("page", "cursor")
    limits: dict[str, int] | None = None
    webhook_events: tuple[str, ...] = ("catalog.updated", "inventory.updated", "order.updated")
    configuration_schema: dict[str, dict[str, object]] | None = None


CONNECTORS: dict[str, ConnectorDefinition] = {
    "custom_rest": ConnectorDefinition(
        provider_key="custom_rest",
        name="API REST personalizada",
        version="1.0",
        source_type="REST",
        auth_types=("none", "bearer", "api_key"),
        capabilities=("catalog.read", "inventory.read", "orders.write", "webhooks.receive", "pagination"),
        endpoint_templates={"catalog": "/products", "inventory": "/inventory", "orders": "/orders"},
        limits={"page_size_max": 500, "timeout_seconds_max": 60, "retries_max": 5},
        configuration_schema={
            "catalog_path": {"type": "string", "default": "/products"},
            "inventory_path": {"type": "string", "default": "/inventory"},
            "orders_path": {"type": "string", "default": "/orders"},
            "pagination_mode": {"type": "enum", "values": ["page", "cursor", "none"]},
        },
    ),
    "eleganthome": ConnectorDefinition(
        provider_key="eleganthome",
        name="ElegantHome",
        version="1.0",
        source_type="REST",
        auth_types=("none", "bearer", "api_key"),
        capabilities=("catalog.read", "inventory.read", "orders.write", "webhooks.receive", "pagination"),
        app_slug="eleganthome",
        # Preserve the legacy adapter's established paths; admins can inspect
        # this contract without switching existing source configurations.
        endpoint_templates={"catalog": "/products", "inventory": "/inventory", "orders": "/orders"},
        limits={"page_size_max": 500, "timeout_seconds_max": 60, "retries_max": 5},
    ),
}


def get_connector(provider_key: str) -> ConnectorDefinition | None:
    return CONNECTORS.get((provider_key or "custom_rest").strip().lower())


def list_connectors() -> list[dict]:
    result = []
    for connector in CONNECTORS.values():
        item = asdict(connector)
        for field in ("auth_types", "capabilities", "entities", "pagination_modes", "webhook_events"):
            item[field] = list(item[field])
        result.append(item)
    return result
