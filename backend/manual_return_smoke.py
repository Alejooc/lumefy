"""Manual return-flow smoke script.

This script makes live HTTP requests only when run directly. Configure
LUMEFY_API_BASE, LUMEFY_SMOKE_USERNAME, and LUMEFY_SMOKE_PASSWORD first.
"""

import os
import sys

import requests


def main() -> int:
    base_url = os.getenv("LUMEFY_API_BASE", "http://localhost:8000/api/v1").rstrip("/")
    username = os.getenv("LUMEFY_SMOKE_USERNAME")
    password = os.getenv("LUMEFY_SMOKE_PASSWORD")
    if not username or not password:
        print("Set LUMEFY_SMOKE_USERNAME and LUMEFY_SMOKE_PASSWORD before running this smoke test.")
        return 2

    response = requests.post(
        f"{base_url}/login/access-token",
        data={"username": username, "password": password},
        timeout=20,
    )
    if response.status_code != 200:
        print("Login failed:", response.text)
        return 1
    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}

    sales = requests.get(f"{base_url}/sales/", params={"status": "DELIVERED"}, headers=headers, timeout=20).json()
    if not sales:
        sales = requests.get(f"{base_url}/sales/", params={"status": "COMPLETED"}, headers=headers, timeout=20).json()
    if not sales:
        print("No DELIVERED or COMPLETED sales found.")
        return 1

    sale = sales[0]
    detail = requests.get(f"{base_url}/sales/{sale['id']}", headers=headers, timeout=20).json()
    if not detail.get("items"):
        print("The selected sale has no returnable items.")
        return 1
    payload = {
        "sale_id": sale["id"],
        "reason": "Manual API smoke test",
        "items": [{"sale_item_id": detail["items"][0]["id"], "quantity": 1}],
    }
    result = requests.post(f"{base_url}/returns", json=payload, headers=headers, timeout=20)
    print("Status:", result.status_code)
    print("Response:", result.text)
    return 0 if result.ok else 1


if __name__ == "__main__":
    sys.exit(main())
