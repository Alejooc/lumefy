from types import SimpleNamespace

import pytest
from fastapi import HTTPException

from app.api.v1.endpoints.apps import _resolve_granted_scopes
from app.schemas.app_marketplace import AppInstallRequest


def test_install_scopes_cannot_exceed_app_configuration():
    app = SimpleNamespace(requested_scopes=["products:read"])
    assert _resolve_granted_scopes(app, AppInstallRequest()) == ["products:read"]
    with pytest.raises(HTTPException) as error:
        _resolve_granted_scopes(app, AppInstallRequest(granted_scopes=["products:read", "sales:create"]))
    assert error.value.status_code == 422


def test_install_requires_all_configured_scopes():
    app = SimpleNamespace(requested_scopes=["products:read", "sales:create"])
    with pytest.raises(HTTPException) as error:
        _resolve_granted_scopes(app, AppInstallRequest(granted_scopes=["products:read"]))
    assert error.value.status_code == 422
