"""Read-only Git inventory. Write the review report to the supplied path."""
import argparse
import collections
import pathlib
import re
import subprocess


def git(*args):
    return subprocess.check_output(["git", *args], stderr=subprocess.DEVNULL).decode("utf-8", errors="surrogateescape")


def group(path):
    if path.endswith((".pyc", ".pyo")) or "__pycache__/" in path:
        return "Generados"
    if path.startswith("backend/alembic/versions/"):
        return "Migraciones"
    if path.startswith("backend/"):
        return "Backend"
    if path.startswith("frontend_mantis/"):
        return "Panel"
    if path.startswith("storefront_nextmerce/"):
        return "Tienda"
    if path.startswith("docs/"):
        return "Documentación"
    return "Infraestructura y otros"


def feature(path):
    name = path.lower()
    for label, words in (
        ("Cartera y facturación", ("invoice", "ledger", "client", "supplier", "billing")),
        ("Inventario y logística", ("inventory", "stock", "warehouse", "logistics", "transfer", "picking", "packing")),
        ("Ventas y compras", ("sale", "purchase", "pos/", "pos_", "return", "procurement")),
        ("Tienda e integraciones", ("storefront", "ecommerce", "integration", "checkout", "eleganthome")),
        ("Plataforma y acceso", ("admin", "company", "companies", "permission", "role", "auth", "plan", "user")),
        ("Catálogo", ("product", "category", "brand", "uom")),
        ("Panel y experiencia", ("dashboard", "navigation", "layout", "theme", "component")),
    ):
        if any(word in name for word in words):
            return label
    return "Revisión general"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("output", type=pathlib.Path)
    args = parser.parse_args()
    records = iter(git("status", "--porcelain=v1", "-z", "--untracked-files=all").split("\0"))
    groups = collections.defaultdict(list)
    for record in records:
        if not record:
            continue
        status, path = record[:2], record[3:]
        if "R" in status or "C" in status:
            next(records)
        category = "Generados" if group(path) == "Generados" else "Eliminaciones" if "D" in status else group(path)
        groups[category].append((status, path))
    lines = ["# Inventario local de integración", "", "Snapshot del árbol local. No modifica archivos de trabajo ni el índice.",
             "", "## Resumen", "", "| Grupo | Entradas |", "|---|---:|"]
    for category, entries in sorted(groups.items()):
        lines.append(f"| {category} | {len(entries)} |")
    stats = git("diff", "--stat").splitlines()
    staged_stats = git("diff", "--cached", "--stat").splitlines()
    untracked = git("ls-files", "--others", "--exclude-standard", "-z").split("\0")
    features = collections.Counter(feature(path) for category, entries in groups.items()
                                   if category not in ("Generados", "Eliminaciones", "Migraciones")
                                   for _, path in entries)
    lines += ["", f"Diff sin preparar: {stats[-1].strip() if stats else 'sin cambios'}.",
              f"Diff preparado en el índice: {staged_stats[-1].strip() if staged_stats else 'sin cambios'}.",
              f"Archivos sin seguimiento: {sum(bool(p) for p in untracked)}.",
              "", "## Funcionalidad estimada", "",
              "Clasificación por nombre de archivo para orientar la revisión. Los archivos compartidos requieren revisión manual.", "",
              "| Área | Entradas |", "|---|---:|"]
    lines += [f"| {name} | {count} |" for name, count in features.most_common()]
    lines += ["", "## Orden de revisión", "",
              "1. Revisar migraciones y su cadena antes de integrar modelos y servicios.",
              "2. Revisar contratos y aislamiento del backend junto con pruebas PostgreSQL.",
              "3. Integrar panel y tienda con sus pruebas y contratos API.",
              "4. Revisar infraestructura y documentación; validar instalación limpia.",
              "5. Revisar eliminaciones y referencias con el propietario. Consultar el índice para las retiradas de generados ya preparadas.",
              "", "## Archivos por grupo", ""]
    for category, entries in sorted(groups.items()):
        lines += [f"### {category}", ""]
        if category == "Generados":
            lines += [f"{len(entries)} entradas. Consultar git status --short para el detalle.", ""]
            continue
        lines += [f"- `{status.strip()}` `{path}`" for status, path in sorted(entries)]
        lines.append("")
    lines += ["## Cadena de migraciones locales", ""]
    local_revisions = []
    for _, path in sorted(groups.get("Migraciones", [])):
        file = pathlib.Path(path)
        if not file.exists():
            continue
        content = file.read_text(encoding="utf-8-sig")
        revision = re.search(r'^revision\s*=\s*["\']([^"\']+)', content, re.M)
        parent = re.search(r'^down_revision\s*=\s*(.+)', content, re.M)
        if revision and parent:
            local_revisions.append((revision.group(1), parent.group(1).strip(), path))
            lines.append(f"- `{revision.group(1)}` ← `{parent.group(1).strip()}` · `{path}`")
    if local_revisions:
        parents = {parent.strip("'\" ") for _, parent, _ in local_revisions}
        children = {revision for revision, _, _ in local_revisions}
        roots = sorted({parent.strip("'\" ") for _, parent, _ in local_revisions
                        if parent.strip("'\" ") not in children})
        heads = sorted(children - parents)
        if len(roots) == 1 and len(heads) == 1:
            lines += [
                "",
                f"La cadena local es lineal: `{roots[0]}` hasta `{heads[0]}`. Integrar todas las revisiones en orden y junto con el código que consume sus tablas/campos; no seleccionar revisiones sueltas.",
            ]
    lines += [
        "",
        "## Secuencia de integración recomendada",
        "",
        "1. Confirmar migraciones y modelos/esquemas correspondientes; conservar dependencias de ramas ya fusionadas y verificar una base vacía con PostgreSQL.",
        "2. Integrar servicios, endpoints, permisos y pruebas backend en el mismo conjunto funcional; verificar aislamiento y recorridos con PostgreSQL desechable.",
        "3. Integrar panel Angular contra los contratos API, seguido por la tienda Next.js; ejecutar pruebas, lint, build y smoke de cada cliente.",
        "4. Integrar workers, configuración e infraestructura; comprobar instalación limpia, migración y restauración en entorno desechable.",
        "5. Revisar eliminaciones y recursos externos al final, con referencias de tráfico/despliegue y aprobación del propietario. Las entradas pyc preparadas se mantienen separadas de los cambios funcionales.",
        "",
        "Este orden documenta dependencias locales; no autoriza commit, publicación ni despliegue.",
    ]
    args.output.write_text("\n".join(lines) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
