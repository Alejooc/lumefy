from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.api.v1.endpoints.developer_marketplace import Manifest, VersionIn, membership, transition
from app.api.v1.endpoints.apps import _resolve_granted_scopes
from app.schemas.app_marketplace import AppInstallRequest


def manifest(**overrides):
    return {
        "name": "Catálogo de prueba", "description": "Conector de catálogo sintético",
        "support_url": "https://example.test/support", "privacy_url": "https://example.test/privacy",
        "docs_url": "https://example.test/docs", "requested_scopes": ["products:read"],
        "capabilities": ["external_api"], **overrides,
    }


def test_manifest_requires_https_and_supported_scopes():
    assert VersionIn(version="1.2.3", manifest=manifest()).version == "1.2.3"
    for values in (
        manifest(support_url="http://example.test"),
        manifest(privacy_url="https://user:secret@example.test"),
        manifest(requested_scopes=["products:write"]),
        manifest(screenshots=["file:///tmp/image.png"]),
    ):
        with pytest.raises(ValidationError):
            Manifest.model_validate(values)
    with pytest.raises(ValidationError):
        VersionIn(version="latest", manifest=manifest())


def test_published_update_requires_all_expanded_permissions():
    app = SimpleNamespace(publisher_name="Editor", requested_scopes=["products:read", "inventory:read"])
    for scopes in ([], ["products:read"], ["products:read", "inventory:read", "orders:write"]):
        with pytest.raises(HTTPException) as error:
            _resolve_granted_scopes(app, AppInstallRequest(granted_scopes=scopes))
        assert error.value.status_code == 422
    assert _resolve_granted_scopes(app, AppInstallRequest(granted_scopes=app.requested_scopes)) == app.requested_scopes


def test_submitted_version_is_immutable_and_approval_is_separate_from_publication():
    actor = uuid4()
    version = SimpleNamespace(status="DRAFT", history=[])
    transition(version, "submit", actor, "Enviada")
    with pytest.raises(HTTPException) as error:
        transition(version, "publish", actor, "Sin revisión")
    assert error.value.status_code == 409
    transition(version, "review", actor, "Revisando")
    transition(version, "approve", actor, "Aprobada")
    assert version.status == "APPROVED"
    transition(version, "publish", actor, "Publicada")
    transition(version, "suspend", actor, "Suspendida")
    assert [entry["status"] for entry in version.history] == [
        "SUBMITTED", "IN_REVIEW", "APPROVED", "PUBLISHED", "SUSPENDED"
    ]


@pytest.mark.asyncio
async def test_membership_denies_other_organizations_and_viewer_writes():
    db = SimpleNamespace(get=AsyncMock(return_value=None))
    with pytest.raises(HTTPException) as missing:
        await membership(db, uuid4(), uuid4())
    assert missing.value.status_code == 404
    db.get.return_value = SimpleNamespace(role="VIEWER")
    with pytest.raises(HTTPException):
        await membership(db, uuid4(), uuid4(), write=True)
    db.get.return_value = SimpleNamespace(role="EDITOR")
    with pytest.raises(HTTPException):
        await membership(db, uuid4(), uuid4(), owner=True)
