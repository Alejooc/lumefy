"""Exercise two independent HTTP contracts using a loopback-only synthetic provider."""
import asyncio
import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import pytest

from app.services import integration_service as integration


@pytest.mark.asyncio
async def test_two_local_provider_contracts_and_transient_retry(monkeypatch):
    seen = []
    class Handler(BaseHTTPRequestHandler):
        def do_GET(self):
            url = urlsplit(self.path)
            query = parse_qs(url.query)
            seen.append((url.path, query))
            if url.path == "/pages" and len([p for p, _ in seen if p == "/pages"]) == 1:
                self.send_response(502)
                self.end_headers()
                return
            if url.path == "/pages":
                page = int(query.get("page", ["1"])[0])
                body = {"data": [{"id": f"p{page}", "name": f"Página {page}"}], "meta": {"pages": 2}}
            else:
                after = query.get("after", [None])[0]
                body = {"results": [{"id": "c2" if after else "c1", "name": "Cursor"}],
                        "paging": {"next": None if after else "next"}}
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(body).encode())
        def log_message(self, *_args):
            pass
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, daemon=True)
    thread.start()
    monkeypatch.setattr(integration.settings, "INTEGRATION_ALLOW_PRIVATE_NETWORKS", True)
    monkeypatch.setattr(integration, "_retry_delay", lambda *args: 0)
    origin = f"http://127.0.0.1:{server.server_port}"
    def source(path, data_path, pagination):
        return SimpleNamespace(provider_key="custom_rest", base_url=origin, auth_type="none", credentials={},
            configuration={"endpoints": {"products": {"path": path, "data_path": data_path, "pagination": pagination}}})
    try:
        pages = source("/pages", "data", {"enabled": True, "type": "page", "per_page": 1, "max_pages": 4})
        cursor = source("/cursor", "results", {"enabled": True, "type": "cursor", "cursor_param": "after",
            "next_cursor_path": "paging.next", "max_pages": 4})
        a, b = await asyncio.gather(integration._fetch_entity(pages, "products"),
                                    integration._fetch_entity(cursor, "products"))
        assert [r["id"] for r in a] == ["p1", "p2"]
        assert [r["id"] for r in b] == ["c1", "c2"]
        assert len([p for p, _ in seen if p == "/pages"]) == 3
        assert any(q.get("after") == ["next"] for p, q in seen if p == "/cursor")
    finally:
        server.shutdown()
        server.server_close()
        thread.join()
