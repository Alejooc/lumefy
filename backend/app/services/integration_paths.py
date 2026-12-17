from typing import Any


def _value(payload: Any, path: str | None, default: Any = None) -> Any:
    if path in (None, "", "."):
        return payload
    current = payload
    for part in str(path).removeprefix("$.").split("."):
        if part.endswith("[]"):
            part = part[:-2]
        if isinstance(current, dict):
            current = current.get(part, default)
        elif isinstance(current, list) and part.isdigit() and int(part) < len(current):
            current = current[int(part)]
        else:
            return default
        if current is default:
            return default
    return current
