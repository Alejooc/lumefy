import asyncio
from types import SimpleNamespace

from app.services.integration_progress import build_terminal_progress, report_batch_progress, report_progress


def test_progress_bounds_values_and_omits_unset_fields():
    events = []

    async def callback(event):
        events.append(event)

    asyncio.run(report_progress(
        callback,
        stage="PROCESSING",
        message="Processing",
        percent=120,
        current=-2,
        total=10,
        entity="products",
    ))

    assert events == [{
        "stage": "PROCESSING",
        "message": "Processing",
        "percent": 100,
        "current": 0,
        "total": 10,
        "entity": "products",
    }]


def test_progress_without_callback_is_a_noop():
    asyncio.run(report_progress(None, stage="DONE", message="Done", percent=-5))


def test_terminal_progress_uses_product_count_first_and_preserves_totals():
    run = SimpleNamespace(
        details={"orders_processed": 9}, products_processed=4, inventory_processed=7,
        items_failed=2, products_created=3, products_updated=1, inventory_updated=6,
    )
    assert build_terminal_progress(run, stage="COMPLETED", message="Done") == {
        "stage": "COMPLETED", "message": "Done", "percent": 100,
        "current": 4, "total": 4, "items_failed": 2, "created": 3, "updated": 1,
    }


def test_terminal_progress_falls_back_to_inventory_then_orders():
    common = dict(items_failed=0, products_created=0, products_updated=0, inventory_updated=5)
    inventory_run = SimpleNamespace(details={}, products_processed=0, inventory_processed=8, **common)
    order_run = SimpleNamespace(details={"orders_processed": "12"}, products_processed=0,
                                inventory_processed=0, **common)
    assert build_terminal_progress(inventory_run, stage="COMPLETED", message="Done")["current"] == 8
    assert build_terminal_progress(order_run, stage="FAILED", message="Failed")["total"] == 12


def test_batch_progress_is_shared_by_catalog_and_inventory_and_throttled():
    async def exercise():
        events = []

        async def callback(event):
            events.append(event)

        catalog = SimpleNamespace(items_failed=2, products_created=3, products_updated=4)
        for current in (0, 1, 25, 50, 51):
            await report_batch_progress(
                callback, catalog, entity="products", label="catálogo", current=current,
                total=51, created_field="products_created", updated_field="products_updated",
            )

        inventory = SimpleNamespace(items_failed=0, inventory_updated=7)
        await report_batch_progress(
            callback, inventory, entity="inventory", label="inventario", current=0,
            total=0, updated_field="inventory_updated",
        )
        return events

    events = asyncio.run(exercise())
    assert [event["current"] for event in events[:4]] == [0, 25, 50, 51]
    assert events[0] == {
        "stage": "PROCESSING", "message": "Procesando catálogo: 0 de 51 registros.",
        "percent": 45, "current": 0, "total": 51, "entity": "products",
        "items_received": 51, "items_total": 51, "items_failed": 2,
        "created": 3, "updated": 4,
    }
    assert events[1]["percent"] == 69
    assert events[3]["percent"] == 95
    assert events[4] == {
        "stage": "PROCESSING", "message": "Procesando inventario: 0 de 0 registros.",
        "percent": 45, "current": 0, "total": 0, "entity": "inventory",
        "items_received": 0, "items_total": 0, "items_failed": 0, "updated": 7,
    }
