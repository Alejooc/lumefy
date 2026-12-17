"""Install and build copies in an owned temporary directory. Never copy .env files."""
import os
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parents[1]


def run(command, cwd, env):
    result = subprocess.run(command, cwd=cwd, env=env, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, errors="replace")
    if result.returncode:
        # Package managers can print registry URLs containing credentials.
        missing = re.search(r"ModuleNotFoundError: No module named ['\"]([\w.]+)['\"]", result.stdout)
        detail = f"missing module {missing.group(1)}" if missing else "see local reproduction"
        raise RuntimeError(f"{pathlib.Path(command[0]).name} failed ({result.returncode}, {detail}); "
                           "reproduce locally to inspect package-manager output")


def main():
    env = os.environ.copy()
    env.update(DATABASE_URL="postgresql+asyncpg://qa:qa@127.0.0.1:1/qa",
               SECRET_KEY="local-clean-install-test-only-32-characters",
               POSTGRES_SERVER="127.0.0.1", POSTGRES_USER="qa", POSTGRES_PASSWORD="qa",
               POSTGRES_DB="qa", POSTGRES_PORT="1", ENVIRONMENT="development",
               FIRST_SUPERUSER="qa@example.test", FIRST_SUPERUSER_PASSWORD="local-qa-only",
               INTERNAL_API_URL="http://127.0.0.1:1/api/v1",
               NEXT_PUBLIC_API_URL="http://127.0.0.1:1/api/v1")
    with tempfile.TemporaryDirectory(prefix="lumefy-clean-") as temporary:
        temp = pathlib.Path(temporary)
        backend = temp / "backend"
        backend.mkdir()
        for name in ("app", "alembic"):
            shutil.copytree(ROOT / "backend" / name, backend / name,
                            ignore=shutil.ignore_patterns("__pycache__", "*.pyc", ".env*"))
        for name in ("requirements.txt", "alembic.ini"):
            shutil.copy2(ROOT / "backend" / name, backend / name)
        run([sys.executable, "-m", "venv", str(temp / "venv")], backend, env)
        python = temp / "venv" / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
        run([str(python), "-m", "pip", "install", "-r", "requirements.txt"], backend, env)
        run([str(python), "-B", "-c", "import app.main"], backend, env)
        print("Backend limpio: instalación e importación correctas", flush=True)
        npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
        if not npm:
            raise RuntimeError("npm unavailable")
        for project in ("frontend_mantis", "storefront_nextmerce"):
            source, target = ROOT / project, temp / project
            target.mkdir()
            for name in ("src", "public"):
                if (source / name).is_dir():
                    shutil.copytree(source / name, target / name,
                                    ignore=shutil.ignore_patterns(".env*", "__pycache__"))
            for file in source.iterdir():
                if file.is_file() and file.suffix in (".json", ".js", ".mjs", ".cjs", ".ts") and not file.name.startswith("."):
                    shutil.copy2(file, target / file.name)
            run([npm, "ci"], target, env)
            run([npm, "run", "build"], target, env)
            print(f"{project} limpio: instalación y build correctos", flush=True)


if __name__ == "__main__":
    main()
