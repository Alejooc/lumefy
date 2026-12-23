"""Run from backend. Fail on audit errors, skipped dependencies or actionable findings."""
import json
from pathlib import Path
import subprocess
import sys


def main():
    result = subprocess.run(
        [sys.executable, "-m", "pip_audit", "-r", "requirements.lock", "--disable-pip", "-f", "json"],
        stdout=subprocess.PIPE,
        check=False,
    )
    if result.returncode not in (0, 1):
        return result.returncode
    packages = json.loads(result.stdout)["dependencies"]
    if not packages:
        return 1
    found = False
    failed = False
    for package in packages:
        if "skip_reason" in package:
            print(package["name"], package["skip_reason"])
            failed = True
            continue
        for issue in package["vulns"]:
            found = True
            print(package["name"], package["version"], issue["id"], "fixes", issue["fix_versions"])
            # https://github.com/advisories/GHSA-rr9w-vmjp-9cg9
            # No ImageMath operations in Lumefy. Both image entry points exclude TIFF.
            # Remove when a patched release is available. A published fix fails CI.
            if (
                package["name"].lower() == "pillow"
                and package["version"] == "13.0.0"
                and issue["id"] in {"CVE-2026-137940", "GHSA-rr9w-vmjp-9cg9"}
                and issue["fix_versions"] == []
                and not any("ImageMath" in p.read_text(encoding="utf-8") for p in Path("app").rglob("*.py"))
            ):
                print("::warning::Pillow CVE-2026-137940 remains unpatched. ImageMath is unused.")
                continue
            failed = True
    return int(failed or (result.returncode != 0 and not found))


if __name__ == "__main__":
    sys.exit(main())
