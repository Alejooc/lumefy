"""Read a Lumefy app catalog. Supply a short-lived token through the environment."""
import json
import os
import sys
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def main():
    base = os.environ["LUMEFY_API_BASE_URL"].rstrip("/")
    url = urlsplit(base)
    if (not url.hostname or url.username or url.password or url.query or url.fragment or
            (url.scheme != "https" and not (url.scheme == "http" and url.hostname in ("127.0.0.1", "localhost", "::1")))):
        raise ValueError("URL no válida")
    token = os.environ["LUMEFY_ACCESS_TOKEN"]
    client = build_opener(NoRedirect())
    path = "/external-apps/sandbox/v1/products" if os.getenv("LUMEFY_SANDBOX") == "1" else "/external-apps/v1/products"
    cursor = None
    while True:
        params = {"limit": 50}
        if cursor:
            params["after"] = cursor
        request = Request(base + path + "?" + urlencode(params), headers={"Authorization": "Bearer " + token})
        with client.open(request, timeout=15) as response:
            page = json.load(response)
        for product in page["data"]:
            print(json.dumps(product, ensure_ascii=False))
        cursor = page.get("next_cursor")
        if not cursor:
            break


if __name__ == "__main__":
    try:
        main()
    except (KeyError, HTTPError, URLError, TimeoutError, ValueError):
        print("No se pudo consultar el catálogo. Revisa la URL, el token y sus permisos.", file=sys.stderr)
        sys.exit(1)
