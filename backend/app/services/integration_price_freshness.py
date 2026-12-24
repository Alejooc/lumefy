"""Optional merchant-defined expiry for supplier price snapshots."""
from datetime import datetime, timezone


def valid_price_max_age(value):
    return value is None or (type(value) is int and 1 <= value <= 525600)


def snapshot_is_fresh(synced_at, configuration, now=None):
    limit = (configuration or {}).get("price_max_age_minutes")
    if limit is None:
        return True
    if not valid_price_max_age(limit) or not isinstance(synced_at, datetime):
        return False
    now = now or datetime.now(timezone.utc)
    synced = synced_at.replace(tzinfo=timezone.utc) if synced_at.tzinfo is None else synced_at.astimezone(timezone.utc)
    if now.tzinfo is None:
        now = now.replace(tzinfo=timezone.utc)
    age = (now - synced).total_seconds()
    return 0 <= age <= limit * 60
