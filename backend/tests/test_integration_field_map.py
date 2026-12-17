from types import SimpleNamespace

from app.services.integration_field_map import field_map, mapped_context, mapped_value


def test_field_map_reads_legacy_configuration_and_mapped_values():
    source = SimpleNamespace(configuration={"field_map": {"product.name": {"path": "data.title"}}})
    mapping = field_map(source)

    assert mapped_value({"data": {"title": "Mapped"}, "name": "Fallback"}, mapping,
                        "product.name", "name") == "Mapped"
    assert mapped_value({"name": "Fallback"}, mapping, "product.name", "name") == "Fallback"
    assert mapped_value({}, mapping, "missing") is None


def test_field_map_defaults_to_empty_mapping():
    assert field_map(SimpleNamespace(configuration=None)) == {}


def test_mapped_context_preserves_zero_values_and_strips_collection_prefix():
    mapping = {"variant.stock": "variants[].stock"}

    assert mapped_context({"stock": 0}, mapping, "variant.stock", "variants[]", "stock") == 0
    assert mapped_context({}, mapping, "variant.stock", "variants[]", "stock") is None
