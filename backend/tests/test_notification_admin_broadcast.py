import asyncio
from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
from uuid import uuid4

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.notification_admin import (
    count_manual_notification_recipients,
    read_manual_notification_history,
    send_manual_notification,
)
from app.models.audit import AuditLog
from app.schemas.notification_template import ManualNotification


def test_broadcast_count_and_history_are_platform_admin_only():
    async def run():
        admin = SimpleNamespace(id=uuid4(), is_superuser=True)
        db = SimpleNamespace(scalar=AsyncMock(return_value=7))
        assert await count_manual_notification_recipients(db, admin) == {"count": 7}

        entry = SimpleNamespace(
            id=uuid4(), created_at=datetime(2026, 12, 17, tzinfo=timezone.utc),
            details={"target_all": True, "target_name": "Toda la plataforma", "target_count": 7,
                     "title": "Mantenimiento", "message": "Aviso", "type": "info", "link": None},
        )
        result = MagicMock()
        result.scalars.return_value.all.return_value = [entry]
        db.execute = AsyncMock(return_value=result)
        history = await read_manual_notification_history(db, admin)
        assert history[0]["target_count"] == 7
        assert history[0]["title"] == "Mantenimiento"

        reader = SimpleNamespace(id=uuid4(), is_superuser=False)
        with pytest.raises(HTTPException) as count_error:
            await count_manual_notification_recipients(db, reader)
        assert count_error.value.status_code == 403
        with pytest.raises(HTTPException) as history_error:
            await read_manual_notification_history(db, reader)
        assert history_error.value.status_code == 403

    asyncio.run(run())


def test_broadcast_stores_notifications_and_audit_history_atomically():
    async def run():
        admin = SimpleNamespace(id=uuid4(), is_superuser=True)
        users = [
            SimpleNamespace(id=uuid4(), full_name="Cuenta QA 1", email="qa1@example.test"),
            SimpleNamespace(id=uuid4(), full_name="Cuenta QA 2", email="qa2@example.test"),
        ]
        result = MagicMock()
        result.scalars.return_value.all.return_value = users
        db = SimpleNamespace(
            execute=AsyncMock(return_value=result),
            add=MagicMock(),
            commit=AsyncMock(),
        )
        response = await send_manual_notification(
            db=db,
            notification_in=ManualNotification(target_all=True, title="Aviso de QA", message="Prueba sintética", type="info"),
            current_user=admin,
        )

        assert response["target_count"] == 2
        assert db.add.call_count == 3
        audit = next(call.args[0] for call in db.add.call_args_list if isinstance(call.args[0], AuditLog))
        assert audit.entity_type == "ManualNotification"
        assert audit.details["target_all"] is True
        assert audit.details["target_count"] == 2
        assert audit.details["title"] == "Aviso de QA"
        db.commit.assert_awaited_once()

    asyncio.run(run())
