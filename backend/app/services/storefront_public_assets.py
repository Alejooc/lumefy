from __future__ import annotations

import mimetypes
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit


def normalize_public_asset_url(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    candidate = value.strip()
    if not candidate:
        return None
    if candidate.startswith("/static/"):
        return candidate
    try:
        parsed = urlsplit(candidate)
    except ValueError:
        return None
    return parsed.path if parsed.path.startswith("/static/") else None


def contains_public_asset(value: Any, asset_url: str) -> bool:
    if isinstance(value, str):
        return normalize_public_asset_url(value) == asset_url
    if isinstance(value, dict):
        return any(contains_public_asset(item, asset_url) for item in value.values())
    if isinstance(value, (list, tuple)):
        return any(contains_public_asset(item, asset_url) for item in value)
    return False


def resolve_public_asset_path(asset_path: str, asset_root: Path) -> tuple[str, Path] | None:
    parts = [part for part in asset_path.strip("/").split("/") if part]
    if (
        len(parts) < 2
        or parts[0] != "static"
        or any(part in {".", ".."} or "\\" in part for part in parts)
    ):
        return None

    root = asset_root.resolve()
    candidate = (root / Path(*parts[1:])).resolve()
    if root not in candidate.parents or not candidate.is_file():
        return None
    media_type = mimetypes.guess_type(candidate.name)[0] or ""
    if not media_type.startswith("image/"):
        return None
    return "/" + "/".join(parts), candidate
