"""Summarize static route inventory and candidate regression tests by API module."""
import collections
import csv
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DECISIONS = {
    "Refactorizar": {"storefront", "integrations"},
    "Completar": {"invoices", "dashboard", "admin", "stock_take", "manufacturing"},
    "Reorganizar": {"roles", "users", "companies", "apps", "notification_admin"},
    "Conservar": {"login", "brands", "units_of_measure", "plans", "system", "notifications"},
}

# Evidence refers to the exercised scenario only. Other routes remain unverified.
MODULE_EVIDENCE = {
    "admin_users": ("test_commercial_http_postgres.py", "Sesión delegada y revocación", "Revisión operativa en staging"),
    "audit": ("test_commercial_http_postgres.py", "Filtro de auditoría aislado por empresa", "Revisión completa de eventos"),
    "branches": ("test_commercial_http_postgres.py", "Consulta de sucursales tras registro", "Edición y eliminación en staging"),
    "companies": ("test_commercial_http_postgres.py", "Consulta de empresa autenticada", "Cambios de perfil en staging"),
    "inventory_locations": ("test_commercial_http_postgres.py", "Alta concurrente y aislamiento de ubicaciones", "Recorrido físico en staging"),
    "notification_admin": ("test_commercial_http_postgres.py", "Plantillas restringidas a plataforma", "Envío con correo de prueba"),
    "notifications": ("test_commercial_http_postgres.py", "Lectura y marcado por propietario", "Entrega externa en staging"),
    "plans": ("test_commercial_http_postgres.py", "Consulta pública y rechazo de administración de empresa", "Gestión de planes en staging"),
    "pricelists": ("test_commercial_http_postgres.py", "Alta y aislamiento de listas de precios", "Reglas de origen en staging"),
    "storefront_coupons": ("test_commercial_http_postgres.py", "Alta de cupón y rechazo entre empresas", "Aplicación con catálogo representativo"),
    "storefront_promotions": ("test_commercial_http_postgres.py", "Alta y consulta de promoción", "Aplicación con catálogo representativo"),
    "system": ("test_commercial_http_postgres.py", "Acceso de empresa a salud global denegado", "Operación de plataforma en staging"),
    "upload": ("test_upload_validation.py", "Validación unitaria de contenido y tamaño de imagen", "Carga integrada en staging"),

    "accounting": ("test_commercial_http_postgres.py", "Asientos balanceados y aislamiento de cuentas", "Conciliación contable completa"),
    "admin": ("test_commercial_http_postgres.py", "Alta de empresa y renovación concurrente", "Soporte y aceptación en staging"),
    "apps": ("test_commercial_http_postgres.py", "Instalación de tienda y publicación por empresa", "Resto de aplicaciones y proveedores en staging"),
    "brands": ("test_commercial_http_postgres.py", "Alta y aislamiento del catálogo", "Resto de operaciones en staging"),
    "categories": ("test_commercial_http_postgres.py", "Alta y aislamiento del catálogo", "Resto de operaciones en staging"),
    "clients": ("test_commercial_http_postgres.py", "Alta y rechazo de lista de precios ajena", "Resto de acciones y exportación"),
    "opportunities": ("test_commercial_http_postgres.py", "Alta, cierre y rechazo de cliente ajeno", "Recorrido completo con usuarios por rol"),
    "dashboard": ("test_merchant_onboarding_postgres.py", "Progreso de activación desde datos", "Activación en staging"),
    "integrations": ("test_integration_webhook_postgres.py", "Firma, reintentos y transacción de webhook", "Proveedor real en sandbox"),
    "inventory": ("test_inventory_transfer_postgres.py", "Traslados y aislamiento en PostgreSQL", "Recorrido logístico en staging"),
    "invoices": ("test_invoice_visibility_postgres.py", "Visibilidad por empresa y permiso", "Recorrido contable completo"),
    "products": ("test_commercial_http_postgres.py", "Alta desde registro hasta primera venta", "Catálogo y publicación en staging"),
    "login": ("test_invoice_http_auth_postgres.py", "Sesiones y acceso entre empresas", "MFA y correo en staging"),
    "logistics": ("test_commercial_http_postgres.py", "Picking, empaque, despacho y entrega", "Validación con roles operativos"),
    "manufacturing": ("test_commercial_http_postgres.py", "Orden y consumo de componentes", "Múltiples ubicaciones y variantes"),
    "pos": ("test_commercial_http_postgres.py", "Cobro concurrente y cierre de caja", "Caja y dispositivos en staging"),
    "procurement": ("test_commercial_http_postgres.py", "Aceptación concurrente y cotización vencida", "Recorrido con proveedores en staging"),
    "purchases": ("test_commercial_http_postgres.py", "Recepción parcial idempotente por variante", "Proveedor y operación en staging"),
    "reports": ("test_commercial_http_postgres.py", "Resumen sin cotizaciones ni ventas ajenas", "Validación de todos los informes en staging"),
    "returns": ("test_commercial_http_postgres.py", "Creación y aprobación concurrentes", "Reembolso con proveedor sandbox"),
    "sales": ("test_commercial_http_postgres.py", "Cotización, venta y cierre", "Circuito comercial en staging"),
    "search": ("test_commercial_http_postgres.py", "Búsqueda por permiso y empresa", "Validación de enlaces en todos los roles"),
    "stock_take": ("test_commercial_http_postgres.py", "Conteo por bodega y aplicación concurrente", "Conteos históricos sin bodega"),
    "storefront": ("test_storefront_reservation_postgres.py", "Reserva de inventario en PostgreSQL", "Dominio, proveedor y compra en staging"),
    "suppliers": ("test_commercial_http_postgres.py", "Alta y rechazo de proveedor ajeno en compras", "Pagos y estado de cuenta en staging"),
    "roles": ("test_invoice_http_auth_postgres.py", "Permisos y aislamiento de roles", "Matriz completa de acciones por rol"),
    "warehouses": ("test_commercial_http_postgres.py", "Bodega principal concurrente y aislamiento", "Operación en staging"),
    "units_of_measure": ("test_commercial_http_postgres.py", "Alta y aislamiento del catálogo", "Resto de operaciones en staging"),
    "users": ("test_invoice_http_auth_postgres.py", "Acceso autenticado y aislamiento", "Alta y gestión completa por rol"),
}


def main():
    groups = collections.defaultdict(list)
    with (ROOT / "docs/route-inventory.csv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            if row["surface"] == "API":
                groups[row["module"]].append(row)
    tests = sorted((ROOT / "backend/tests").glob("test_*.py"))
    lines = ["# Auditoría funcional por módulo", "",
             "Inventario estático derivado de route-inventory.csv. Las decisiones orientan la revisión y requieren evidencia de recorrido. "
             "Los nombres de pruebas son candidatos por coincidencia de nombre; no acreditan cobertura completa.", "",
             "| Módulo | Rutas | Decisión | Actor o permiso observado | Tareas API | Pruebas candidatas |",
             "|---|---:|---|---|---|---|"]
    for module, routes in sorted(groups.items()):
        decision = next((label for label, names in DECISIONS.items() if module in names), "Mejorar")
        permissions = sorted({p for r in routes for p in r["permission_hint"].split(",")
                              if p not in ("revisar", "current_user")})
        tasks = sorted({r["handler"] for r in routes})
        stem = module.rstrip("s")
        candidates = [t.name for t in tests if stem in t.name]
        def compact(values, limit):
            return ", ".join(values[:limit]) + (f" (+{len(values)-limit})" if len(values) > limit else "") or "Revisar"
        lines.append(f"| {module} | {len(routes)} | {decision} | {compact(permissions, 4)} | "
                     f"{compact(tasks, 3)} | {compact(candidates, 3)} |")
    lines += ["", "## Evidencia de recorridos locales", "",
              "Cada fila identifica un caso probado. Las pruebas PostgreSQL usan bases desechables. "
              "Los pendientes delimitan el alcance de la evidencia.", "",
              "| Módulo | Caso comprobado | Prueba | Pendiente |", "|---|---|---|---|"]
    for module, (test, outcome, pending) in sorted(MODULE_EVIDENCE.items()):
        if module not in groups or not (ROOT / "backend/tests" / test).is_file():
            raise ValueError(f"Evidencia inexistente para {module}: {test}")
        lines.append(f"| {module} | {outcome} | [Prueba](../backend/tests/{test}) | {pending} |")
    uncovered = sorted(set(groups) - set(MODULE_EVIDENCE))
    lines += ["", "Sin evidencia asignada", ", ".join(uncovered) + "." if uncovered else "Todos los módulos tienen evidencia parcial asignada.", "",
              "Los permisos personalizados, rutas heredadas, acciones de interfaz y dependencias dinámicas requieren revisión manual. "
              "No se autoriza retirar módulos a partir de este inventario.", ""]
    (ROOT / "docs/functional-audit.md").write_text("\n".join(lines), encoding="utf-8")


if __name__ == "__main__":
    main()
