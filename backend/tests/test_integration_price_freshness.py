from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock
from uuid import uuid4

import pytest

from app.services.integration_price_freshness import snapshot_is_fresh, valid_price_max_age
from app.services.pricing import load_price_list_context


def test_optional_price_expiry():
    now = datetime(2026, 12, 24, tzinfo=timezone.utc)
    assert snapshot_is_fresh(None, {}, now)
    assert snapshot_is_fresh(now - timedelta(minutes=10), {"price_max_age_minutes": 10}, now)
    assert not snapshot_is_fresh(now - timedelta(minutes=11), {"price_max_age_minutes": 10}, now)
    assert not snapshot_is_fresh(None, {"price_max_age_minutes": 10}, now)
    assert not snapshot_is_fresh(now + timedelta(minutes=1), {"price_max_age_minutes": 10}, now)
    assert not valid_price_max_age(True) and not valid_price_max_age(0)


@pytest.mark.asyncio
async def test_expired_source_is_not_used_in_price_context():
    product, source, listing, company = (uuid4() for _ in range(4))
    rule = SimpleNamespace(source_id=source)
    empty, rules, links, snapshots = Mock(), Mock(), Mock(), Mock()
    empty.scalars.return_value.all.return_value = []
    rules.scalars.return_value.all.return_value = [rule]
    links.all.return_value = []
    snapshots.all.return_value = [(SimpleNamespace(source_id=source, product_id=product, variant_id=None,
        external_price=90, external_cost=50, currency="COP", synced_at=datetime.utcnow() - timedelta(hours=2)),
        {"price_max_age_minutes": 30})]
    db = SimpleNamespace(scalar=AsyncMock(return_value=SimpleNamespace(id=listing, source_id=None)),
                         execute=AsyncMock(side_effect=[empty, rules, links, snapshots]))
    context = await load_price_list_context(db, listing, [product], company)
    assert not context.external_by_source
