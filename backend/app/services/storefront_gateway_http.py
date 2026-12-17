from __future__ import annotations

import asyncio
from typing import Any, Callable


async def request_gateway(
    requester: Callable[..., Any],
    url: str,
    **request_options: Any,
) -> Any:
    """Run a synchronous provider request without blocking the async request loop."""
    return await asyncio.to_thread(requester, url, **request_options)


async def post_gateway_request(
    requester: Callable[..., Any],
    url: str,
    **request_options: Any,
) -> Any:
    return await request_gateway(requester, url, **request_options)
