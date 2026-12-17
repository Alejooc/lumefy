"""Static route inventory. Lazy routes and dynamic dependencies require runtime review."""
import ast
import csv
import pathlib
import re

ROOT = pathlib.Path(__file__).resolve().parents[1]


def literal(node, fallback=""):
    try:
        return ast.literal_eval(node)
    except (ValueError, TypeError):
        return fallback


def main():
    api = ast.parse((ROOT / "backend/app/api/v1/api.py").read_text(encoding="utf-8-sig"))
    rows = []
    for call in ast.walk(api):
        if not isinstance(call, ast.Call) or not isinstance(call.func, ast.Attribute):
            continue
        if call.func.attr != "include_router" or not call.args:
            continue
        module = call.args[0]
        if not isinstance(module, ast.Attribute) or not isinstance(module.value, ast.Name):
            continue
        name = module.value.id
        prefix = next((literal(k.value) for k in call.keywords if k.arg == "prefix"), "")
        file = ROOT / f"backend/app/api/v1/endpoints/{name}.py"
        if not file.exists():
            continue
        source = file.read_text(encoding="utf-8-sig")
        tree = ast.parse(source)
        for fn in ast.walk(tree):
            if not isinstance(fn, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            segment = ast.get_source_segment(source, fn) or ""
            permissions = sorted(set(re.findall(r'PermissionChecker\(["\']([^"\']+)', segment)))
            guards = ",".join(permissions) or ("current_user" if "get_current_user" in segment else "revisar")
            for dec in fn.decorator_list:
                if isinstance(dec, ast.Call) and isinstance(dec.func, ast.Attribute):
                    if dec.func.attr in {"get", "post", "put", "patch", "delete"} and dec.args:
                        rows.append(["API", dec.func.attr.upper(), prefix + str(literal(dec.args[0])),
                                     name, guards, str(file.relative_to(ROOT)), fn.lineno, fn.name])
    for file in (ROOT / "frontend_mantis/src/app").rglob("*routing*.ts"):
        source = file.read_text(encoding="utf-8-sig")
        for match in re.finditer(r"\bpath\s*:\s*['\"]([^'\"]*)['\"]", source):
            following = source[match.end():match.end() + 500]
            following = re.split(r"\bpath\s*:", following, maxsplit=1)[0]
            hints = re.findall(r"['\"]((?:manage|view|create)_[\w]+)['\"]", following)
            rows.append(["Panel", "ROUTE", match.group(1), "", ",".join(hints) or "revisar ruta padre",
                         str(file.relative_to(ROOT)), source.count("\n", 0, match.start()) + 1, ""])
    nav = ROOT / "frontend_mantis/src/app/theme/layouts/admin-layout/navigation/navigation.ts"
    source = nav.read_text(encoding="utf-8-sig")
    for match in re.finditer(r"\burl\s*:\s*['\"]([^'\"]+)['\"]", source):
        following = re.split(r"\}", source[match.end():], maxsplit=1)[0]
        hints = re.findall(r"['\"]((?:manage|view|create)_[\w]+)['\"]", following)
        rows.append(["Panel", "MENU", match.group(1), "", ",".join(hints) or "revisar padre",
                     str(nav.relative_to(ROOT)), source.count("\n", 0, match.start()) + 1, ""])
    for file in (ROOT / "storefront_nextmerce/src/app").rglob("page.tsx"):
        route = file.parent.relative_to(ROOT / "storefront_nextmerce/src/app").as_posix()
        route = re.sub(r"\([^/]+\)/?", "", route).strip("./")
        rows.append(["Tienda", "PAGE", "/" + route, "", "revisar middleware",
                     str(file.relative_to(ROOT)), 1, ""])
    output = ROOT / "docs/route-inventory.csv"
    with output.open("w", encoding="utf-8", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["surface", "method", "path", "module", "permission_hint", "source", "line", "handler"])
        writer.writerows(sorted(rows, key=lambda r: (r[0], r[2], r[1])))
    print(f"{len(rows)} declaraciones en {output.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
