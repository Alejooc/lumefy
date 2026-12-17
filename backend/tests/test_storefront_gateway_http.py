import threading

import pytest

from app.services.storefront_gateway_http import post_gateway_request, request_gateway


@pytest.mark.asyncio
async def test_provider_post_runs_off_the_event_loop_and_preserves_options():
    event_loop_thread = threading.get_ident()

    def requester(url, **options):
        return threading.get_ident(), url, options

    result = await post_gateway_request(
        requester,
        "https://provider.example/intent",
        json={"amount": 12},
        timeout=15,
    )

    worker_thread, url, options = result
    assert worker_thread != event_loop_thread
    assert url == "https://provider.example/intent"
    assert options == {"json": {"amount": 12}, "timeout": 15}


@pytest.mark.asyncio
async def test_provider_get_uses_same_non_blocking_dispatch():
    event_loop_thread = threading.get_ident()
    result = await request_gateway(
        lambda url, **options: (threading.get_ident(), url, options),
        "https://provider.example/payment/1",
        headers={"Authorization": "Bearer test"},
        timeout=15,
    )
    worker_thread, url, options = result
    assert worker_thread != event_loop_thread
    assert url.endswith("/payment/1")
    assert options == {"headers": {"Authorization": "Bearer test"}, "timeout": 15}
