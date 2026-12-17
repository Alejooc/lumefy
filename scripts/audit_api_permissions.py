"""Inventory registered FastAPI routes and dependency guards without serving requests."""
import csv
import inspect
import os
import re
import secrets
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "backend"))
# Route registration needs settings. No database connection is opened.
os.environ.update({
    "POSTGRES_SERVER": "127.0.0.1", "POSTGRES_PORT": "5432",
    "POSTGRES_USER": "audit", "POSTGRES_PASSWORD": secrets.token_urlsafe(),
    "POSTGRES_DB": "audit", "SECRET_KEY": secrets.token_urlsafe(48),
    "DATABASE_URL": "postgresql+asyncpg://audit@127.0.0.1:5432/audit",
    "FIRST_SUPERUSER": "audit@example.com", "FIRST_SUPERUSER_PASSWORD": secrets.token_urlsafe(32),
})

from fastapi.routing import APIRoute
from app.core.permissions import PermissionChecker
from app.core.storefront_access import StorefrontPermissionChecker
from app.main import app


def dependency_names(dependant):
    names = set()
    pending = list(dependant.dependencies)
    while pending:
        dep = pending.pop()
        call = dep.call
        if isinstance(call, StorefrontPermissionChecker):
            names.add("permission:" + call.required_permission)
            names.add("app:ecommerce")
        elif isinstance(call, PermissionChecker):
            names.add("permission:" + call.required_permission)
        elif call is not None:
            name = getattr(call, "__qualname__", type(call).__qualname__)
            module = getattr(call, "__module__", type(call).__module__)
            names.add(module + "." + name)
            if inspect.isfunction(call) and name.startswith("require_"):
                source = inspect.getsource(call)
                names.update("permission:" + key for key in
                             re.findall(r'PermissionChecker\(["\']([^"\']+)', source))
        pending.extend(dep.dependencies)
    return sorted(names)


def main():
    rows = []
    def registered(routes, prefix=""):
        for route in routes:
            if hasattr(route, "original_router"):
                yield from registered(route.original_router.routes, prefix + route.include_context.prefix)
            elif isinstance(route, APIRoute):
                yield prefix + route.path, route

    for path, route in registered(app.routes):
        guards = dependency_names(route.dependant)
        permissions = [name.removeprefix("permission:") for name in guards if name.startswith("permission:")]
        other = [name for name in guards if not name.startswith("permission:")]
        auth = any(name.endswith(".get_current_user") or name.endswith(".get_current_active_user") for name in other)
        customer = any(name.endswith(".get_current_storefront_customer") for name in other)
        access = "permission" if permissions else "customer" if customer else "authenticated" if auth else "review"
        source = inspect.getsource(route.endpoint)
        checks = set(re.findall(r"\b(_require_\w+|_has_permission|has_permission|has_any_permission|ensure_superuser)\s*\(", source))
        checks.update("permission:" + key for key in re.findall(r'PermissionChecker\(["\']([^"\']+)', source))
        if "current_user.is_superuser" in source:
            checks.add("current_user.is_superuser")
        for method in sorted(route.methods or []):
            rows.append((method, path, access, " | ".join(permissions), " | ".join(other),
                         " | ".join(sorted(checks)),
                         route.endpoint.__module__ + "." + route.endpoint.__name__))
    output = ROOT / "docs/api-permission-inventory.csv"
    with output.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(("method", "path", "access_hint", "permissions", "dependencies", "handler_checks", "handler"))
        writer.writerows(sorted(rows))
    print(f"{len(rows)} rutas registradas en {output.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
