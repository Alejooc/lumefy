from types import SimpleNamespace

import pytest

from app.services.integration_catalog_identities import validate_catalog_identities
from app.services.integration_errors import IntegrationRequestError


def test_catalog_identity_validation_tracks_unique_rows_across_pages():
    source = SimpleNamespace(configuration={"field_map": {"product.external_id": {"path": "data.id"}}})
    seen = {"previous"}

    validate_catalog_identities(source, [{"data": {"id": "current"}}, {"data": {"id": ""}}], seen, page=2)

    assert seen == {"previous", "current"}


@pytest.mark.parametrize("rows,seen", [
    ([{"id": "same"}, {"external_id": "same"}], set()),
    ([{"id": "already-seen"}], {"already-seen"}),
])
def test_catalog_identity_validation_rejects_page_and_cross_page_duplicates(rows, seen):
    original = set(seen)
    with pytest.raises(IntegrationRequestError, match="identificadores repetidos"):
        validate_catalog_identities(SimpleNamespace(configuration={}), rows, seen, page=4)
    assert seen == original
