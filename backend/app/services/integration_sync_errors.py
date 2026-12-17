"""Bounded, privacy-conscious diagnostics for records skipped by syncs."""

from typing import Any

from app.models.integration import IntegrationSyncRun

MAX_SYNC_ERROR_SAMPLES = 100


def record_sync_item_error(
    run: IntegrationSyncRun,
    reason: str,
    **context: Any,
) -> None:
    """Count errors and retain only small scalar identifiers, never payloads."""
    details = dict(run.details or {})
    counts = dict(details.get("error_counts") or {})
    counts[reason] = int(counts.get(reason, 0)) + 1
    samples = list(details.get("error_samples") or [])
    if len(samples) < MAX_SYNC_ERROR_SAMPLES:
        sample: dict[str, str] = {"reason": reason}
        for key, value in context.items():
            if value in (None, "") or isinstance(value, (dict, list, tuple, set)):
                continue
            text = str(value).strip()
            if text:
                sample[str(key)] = text[:200]
        samples.append(sample)
    details["error_counts"] = counts
    details["error_samples"] = samples
    run.details = details
