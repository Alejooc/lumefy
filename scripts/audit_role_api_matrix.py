"""Summarize declared API permission access for base or custom tenant roles."""
import argparse
import csv
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def classify(row, permissions, has_permission):
    required = [part.strip() for part in row["permissions"].split("|") if part.strip()]
    required.extend(
        dependency.removeprefix("permission:")
        for dependency in row.get("dependencies", "").split("|")
        if dependency.strip().startswith("permission:")
    )
    handler_checks = {
        check.strip() for check in row.get("handler_checks", "").split("|") if check.strip()
    }
    dependencies = row.get("dependencies", "")
    if "check_pos_app" in dependencies:
        can_create = permissions.get("all") or has_permission(permissions, "create_sales") or has_permission(permissions, "manage_sales")
        can_use_pos = permissions.get("all") or has_permission(permissions, "pos_access") or has_permission(permissions, "manage_sales")
        if not (can_create and can_use_pos):
            return "DENEGADO"
    superuser_only = {
        "ensure_superuser",
        "_require_superuser",
        "current_user.is_superuser",
    }
    if handler_checks & superuser_only:
        # The matrix contains tenant roles, not platform superuser accounts.
        return "DENEGADO"
    for permission in required:
        if permission == "manage_saas" or not (
            permissions.get("all") or has_permission(permissions, permission)
        ):
            return "DENEGADO"
    # Handler checks may impose additional conditions. Public and authenticated
    # routes also need review of ownership and business-state checks.
    if handler_checks or "app:" in dependencies or "check_pos_app" in dependencies:
        dynamic_any = {
            "_require_invoice_access": {"manage_sales", "manage_inventory", "manage_company"},
            "_has_permission": {"manage_sales"},
        }
        path = row.get("path", "")
        if "_has_permission" in handler_checks and path.endswith("/sessions/{session_id}/stats"):
            return "AUTENTICADO + REGLA*"
        if "_has_permission" in handler_checks and path.endswith("/sales/{sale_id}/void"):
            return "PERMISO + CONFIG*" if (
                permissions.get("all") or has_permission(permissions, "manage_sales")
            ) else "CONFIGURABLE*"
        if "_has_permission" in handler_checks and path.endswith("/sessions/{session_id}/reopen"):
            if not (permissions.get("all") or has_permission(permissions, "manage_sales")):
                return "DENEGADO"
            return "PERMISO + REGLA*"
        for check, alternatives in dynamic_any.items():
            if check == "_has_permission" and path.endswith((
                "/sessions/{session_id}/stats", "/sales/{sale_id}/void", "/sessions/{session_id}/reopen"
            )):
                continue
            if check in handler_checks and not any(
                permissions.get("all") or has_permission(permissions, item) for item in alternatives
            ):
                return "DENEGADO"
        if required:
            return "PERMISO + REGLA*"
        if "check_pos_app" in dependencies:
            return "PERMISO + REGLA*"
        if handler_checks & {"_require_invoice_access", "_has_permission", "_require_manageable_user"}:
            return "PERMISO + REGLA*"
        return "REVISAR"
    if not required:
        access = row.get("access_hint", "")
        if access == "authenticated":
            return "AUTENTICADO*"
        if access in {"review", "customer"}:
            return "SIN SESIÓN*"
        return "REVISAR"
    return "PERMISO DECLARADO"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--roles", type=Path, help="JSON mapping role names to permission dictionaries")
    parser.add_argument("--output", type=Path, default=ROOT / "docs/api-role-matrix.csv")
    args = parser.parse_args()

    # Importing the inventory configures isolated audit settings without connecting.
    from audit_api_permissions import ROOT as _root
    from app.api.v1.endpoints.roles import DEFAULT_ROLE_TEMPLATES
    from app.core.permissions import _has_permission

    roles = json.loads(args.roles.read_text(encoding="utf-8")) if args.roles else {
        role["name"]: role["permissions"] for role in DEFAULT_ROLE_TEMPLATES
    }
    with (ROOT / "docs/api-permission-inventory.csv").open(encoding="utf-8", newline="") as source:
        rows = list(csv.DictReader(source))
    with args.output.open("w", encoding="utf-8", newline="") as target:
        writer = csv.writer(target)
        writer.writerow(["method", "path", *roles])
        for row in rows:
            writer.writerow([row["method"], row["path"],
                             *(classify(row, permissions, _has_permission) for permissions in roles.values())])
    print(f"{len(rows)} rutas, {len(roles)} roles: {args.output}")


if __name__ == "__main__":
    main()
