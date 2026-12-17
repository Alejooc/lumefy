from types import SimpleNamespace

from app.services.integration_sync_errors import MAX_SYNC_ERROR_SAMPLES, record_sync_item_error


def test_sync_errors_count_and_retain_only_bounded_scalar_context():
    run = SimpleNamespace(details={"existing": "kept"})
    record_sync_item_error(
        run,
        "invalid_product",
        sku=" SKU-1 ",
        payload={"credential": "private"},
        note="x" * 250,
    )
    record_sync_item_error(run, "invalid_product", sku="SKU-2")

    assert run.details["existing"] == "kept"
    assert run.details["error_counts"] == {"invalid_product": 2}
    assert run.details["error_samples"] == [
        {"reason": "invalid_product", "sku": "SKU-1", "note": "x" * 200},
        {"reason": "invalid_product", "sku": "SKU-2"},
    ]
    assert "credential" not in str(run.details)


def test_sync_error_samples_are_capped_but_counts_continue():
    run = SimpleNamespace(details=None)
    for index in range(MAX_SYNC_ERROR_SAMPLES + 1):
        record_sync_item_error(run, "bad_row", row=index)

    assert run.details["error_counts"] == {"bad_row": MAX_SYNC_ERROR_SAMPLES + 1}
    assert len(run.details["error_samples"]) == MAX_SYNC_ERROR_SAMPLES
