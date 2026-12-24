from types import SimpleNamespace

from app.services.integration_field_map import field_map, mapped_context, mapped_value
from app.services.integration_sync_queue import configuration_fingerprint


def test_field_map_reads_legacy_configuration_and_mapped_values():
    source = SimpleNamespace(configuration={"field_map": {"product.name": {"path": "data.title"}}})
    mapping = field_map(source)

    assert mapped_value({"data": {"title": "Mapped"}, "name": "Fallback"}, mapping,
                        "product.name", "name") == "Mapped"
    assert mapped_value({"name": "Fallback"}, mapping, "product.name", "name") == "Fallback"
    assert mapped_value({}, mapping, "missing") is None


def test_field_map_defaults_to_empty_mapping():
    assert field_map(SimpleNamespace(configuration=None)) == {}


def test_explicitly_excluded_mapping_does_not_fall_back_to_provider_aliases():
    item = {"props": [{"property": "Color", "value": "Azul"}], "color": "Azul"}
    mapping = {"product.color": {"path": "props[].value", "enabled": False}}

    assert mapped_value(item, mapping, "product.color", "color") is None


def test_legacy_fallback_remains_available_when_field_is_not_excluded():
    assert mapped_value({"color": "Azul"}, {}, "product.color", "color") == "Azul"


def test_reviewed_configuration_fingerprint_is_stable_and_changes_with_mapping():
    reviewed = {"field_map": {"product.name": "title"}, "entities": ["products"]}

    assert configuration_fingerprint(reviewed) == configuration_fingerprint(
        {"entities": ["products"], "field_map": {"product.name": "title"}}
    )
    assert configuration_fingerprint(reviewed) != configuration_fingerprint(
        {"field_map": {"product.name": "label"}, "entities": ["products"]}
    )


def test_mapped_context_preserves_zero_values_and_strips_collection_prefix():
    mapping = {"variant.stock": "variants[].stock"}

    assert mapped_context({"stock": 0}, mapping, "variant.stock", "variants[]", "stock") == 0
    assert mapped_context({}, mapping, "variant.stock", "variants[]", "stock") is None
