import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location(
    "audit_role_api_matrix", Path(__file__).resolve().parents[2] / "scripts/audit_role_api_matrix.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


def test_role_matrix_distinguishes_declared_and_dynamic_access():
    row = {"permissions": "view_sales", "handler_checks": "", "access_hint": "permission"}
    has = lambda permissions, key: permissions.get(key, False)
    assert module.classify(row, {"view_sales": True}, has) == "PERMISO DECLARADO"
    assert module.classify(row, {}, has) == "DENEGADO"
    assert module.classify({**row, "handler_checks": "_require_owner"}, {"all": True}, has) == "PERMISO + REGLA*"
    assert module.classify({**row, "permissions": "manage_saas"}, {"all": True}, has) == "DENEGADO"
    assert module.classify({**row, "permissions": "", "access_hint": "authenticated"}, {"all": True}, has) == "AUTENTICADO*"
    assert module.classify({**row, "permissions": "", "access_hint": "review"}, {"all": True}, has) == "SIN SESIÓN*"
    for check in ("ensure_superuser", "_require_superuser", "current_user.is_superuser"):
        assert module.classify({**row, "permissions": "", "handler_checks": check}, {"all": True}, has) == "DENEGADO"
    assert module.classify({**row, "permissions": "", "handler_checks": "_require_invoice_access"}, {"all": True}, has) == "PERMISO + REGLA*"
    assert module.classify({**row, "permissions": "", "dependencies": "app:ecommerce"}, {"all": True}, has) == "REVISAR"
    assert module.classify({**row, "dependencies": "app:ecommerce"}, {"view_sales": True}, has) == "PERMISO + REGLA*"


def test_role_matrix_resolves_dynamic_commercial_permissions():
    has = lambda permissions, key: permissions.get(key, False)
    invoice = {"permissions": "", "dependencies": "", "handler_checks": "_require_invoice_access"}
    assert module.classify(invoice, {"manage_sales": True}, has) == "PERMISO + REGLA*"
    assert module.classify(invoice, {"view_sales": True}, has) == "DENEGADO"
    pos = {"permissions": "", "dependencies": "", "handler_checks": "_has_permission"}
    assert module.classify(pos, {"manage_sales": True}, has) == "PERMISO + REGLA*"
    assert module.classify(pos, {"manage_inventory": True}, has) == "DENEGADO"
    pos_dependencies = "app.api.v1.endpoints.pos.check_pos_app"
    stats = {**pos, "path": "/api/v1/pos/sessions/{session_id}/stats", "dependencies": pos_dependencies}
    assert module.classify(stats, {"pos_access": True, "create_sales": True}, has) == "AUTENTICADO + REGLA*"
    assert module.classify(stats, {"manage_inventory": True}, has) == "DENEGADO"
    void = {**pos, "path": "/api/v1/pos/sales/{sale_id}/void"}
    assert module.classify(void, {"manage_sales": True}, has) == "PERMISO + CONFIG*"
    assert module.classify(void, {"manage_inventory": True}, has) == "CONFIGURABLE*"
    reopen = {**pos, "path": "/api/v1/pos/sessions/{session_id}/reopen"}
    assert module.classify(reopen, {"manage_sales": True}, has) == "PERMISO + REGLA*"
    assert module.classify(reopen, {"manage_inventory": True}, has) == "DENEGADO"
    user_update = {"permissions": "", "dependencies": "permission:manage_users",
                   "handler_checks": "_require_manageable_user"}
    assert module.classify(user_update, {"manage_users": True, "manage_company": True}, has) == "PERMISO + REGLA*"
    assert module.classify(user_update, {"manage_users": True}, has) == "PERMISO + REGLA*"
    assert module.classify(user_update, {"manage_company": True}, has) == "DENEGADO"
