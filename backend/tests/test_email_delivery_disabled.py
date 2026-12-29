import asyncio
from unittest.mock import AsyncMock, patch

from app.core.config import settings
from app.services.email import EmailService


def test_disabled_delivery_never_opens_smtp():
    with patch.object(settings, "MAIL_DELIVERY_ENABLED", False), patch(
        "app.services.email.aiosmtplib.send", new_callable=AsyncMock
    ) as send:
        asyncio.run(EmailService.send_email("buyer@example.test", "QA", "<p>QA</p>"))
        send.assert_not_awaited()
