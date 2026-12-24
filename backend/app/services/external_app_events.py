"""Durable, tenant-scoped product webhooks using the existing outbox and delivery log."""
import asyncio
import json
from datetime import datetime, timedelta

from sqlalchemy import select

from app.core.app_security import sign_webhook_payload
from app.models.app_definition import AppDefinition
from app.models.app_webhook_delivery import AppWebhookDelivery
from app.models.company_app_install import CompanyAppInstall
from app.services.installed_app_manifest import installed_manifest

MAX_ATTEMPTS = 5


async def queue_product_webhooks(db, event):
    if event.event_type != "product.changed":
        return
    rows = (await db.execute(select(CompanyAppInstall, AppDefinition).join(
        AppDefinition, AppDefinition.id == CompanyAppInstall.app_id
    ).where(CompanyAppInstall.company_id == event.company_id, CompanyAppInstall.is_enabled.is_(True),
            AppDefinition.is_active.is_(True)))).all()
    for install, app in rows:
        manifest = await installed_manifest(db, install, app)
        if ("products:read" not in (install.granted_scopes or []) or not install.webhook_secret or
                not manifest or not {"webhooks", "webhook_consumer"}.intersection(manifest.get("capabilities") or [])):
            continue
        endpoint = install.webhook_url or (install.settings or {}).get("webhook_url") or manifest.get("events_url")
        if not isinstance(endpoint, str) or not endpoint.startswith("https://"):
            continue
        exists = await db.scalar(select(AppWebhookDelivery.id).where(
            AppWebhookDelivery.outbox_event_id == event.id, AppWebhookDelivery.install_id == install.id
        ))
        if exists:
            continue
        envelope = {"event_id": str(event.id), "event": "product.changed", "api_version": "v1",
                    "app_version": install.installed_version,
                    "company_id": str(event.company_id), "created_at": event.created_at.isoformat(),
                    "data": {"product_id": str(event.aggregate_id), "operation": event.payload.get("operation")}}
        db.add(AppWebhookDelivery(company_id=event.company_id, app_id=app.id, install_id=install.id,
            outbox_event_id=event.id, event_name="product.changed", endpoint=endpoint, request_payload=envelope,
            success=False, attempt_number=0, next_attempt_at=datetime.utcnow()))


async def deliver_pending_product_webhooks(db, post):
    now = datetime.utcnow()
    deliveries = (await db.scalars(select(AppWebhookDelivery).where(
        AppWebhookDelivery.outbox_event_id.is_not(None), AppWebhookDelivery.next_attempt_at <= now,
        AppWebhookDelivery.success.is_(False),
    ).order_by(AppWebhookDelivery.next_attempt_at).limit(20).with_for_update(skip_locked=True))).all()
    for delivery in deliveries:
        install = await db.get(CompanyAppInstall, delivery.install_id)
        app = await db.get(AppDefinition, delivery.app_id)
        manifest = await installed_manifest(db, install, app) if install and app else None
        if (not install or not app or not install.is_enabled or not app.is_active or
                install.company_id != delivery.company_id or "products:read" not in (install.granted_scopes or []) or
                not install.webhook_secret or not manifest or
                not {"webhooks", "webhook_consumer"}.intersection(manifest.get("capabilities") or []) or
                (delivery.request_payload.get("app_version") and
                 delivery.request_payload["app_version"] != install.installed_version)):
            delivery.next_attempt_at = None
            delivery.error_message = "installation_inactive"
            continue
        body = json.dumps(delivery.request_payload, separators=(",", ":"), ensure_ascii=False).encode()
        signature = sign_webhook_payload(install.webhook_secret, body)
        headers = {"Content-Type": "application/json", "X-Lumefy-Event": delivery.event_name,
                   "X-Lumefy-Signature": signature, "X-Lumefy-Event-Id": str(delivery.outbox_event_id)}
        ok, status, _ = await asyncio.to_thread(post, delivery.endpoint, body, headers)
        delivery.attempt_number += 1
        delivery.signature = signature
        delivery.success = ok
        delivery.status_code = status
        delivery.error_message = None if ok else "webhook_delivery_failed"
        delivery.next_attempt_at = (now + timedelta(seconds=min(3600, 30 * 2 ** (delivery.attempt_number - 1)))
                                    if not ok and delivery.attempt_number < MAX_ATTEMPTS else None)
    await db.commit()
    return len(deliveries)
