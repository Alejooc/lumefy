from app.services.integration_service import (
    _collect_product_attributes, _collect_variant_attributes, _merge_imported_attributes,
    _suggest_mapping_from_sample, _retain_unseen_attribute_choices,
)


def test_changing_samples_preserve_manual_values_and_remove_only_imported_values():
    first = {"id": "p1", "name": "Producto", "props": [
        {"property": "Color", "value": "Blanco"}, {"property": "Medida", "value": "160"}],
        "variants": [{"id": "v1", "sku": "SKU-1", "attributes": {"Color": "Blanco", "Medida": "160"}}]}
    second = {"id": "p2", "name": "Otro", "specs": [{"spec": "Material", "value": "Algodón"}],
              "props": [{"property": "Medida", "value": "190"}, {"property": "Nuevo", "value": "Sí"}],
              "variants": [{"id": "v2", "sku": "SKU-2", "stock": 0,
                            "attributes": {"Medida": "190", "Color": "Azul"}}]}
    for sample in (first, second):
        suggestions = {s["canonical"]: s for s in _suggest_mapping_from_sample(sample)["suggestions"]}
        assert "Medida" in suggestions["product.attributes.props"]["attribute_keys"]
        assert "Medida" in suggestions["variant.attributes"]["attribute_keys"]
    mapping = {"product.attributes.props": "props[]", "variant.attributes": "variants[].attributes"}
    selection = {"product.attributes.props": ["Medida"], "variant.attributes": ["Medida"]}
    assert _collect_product_attributes(second, mapping, selection) == {"Medida": "190"}
    assert _collect_variant_attributes(second["variants"][0], mapping, "variants[]", selection) == {"Medida": "190"}
    assert second["variants"][0]["stock"] == 0
    existing = {"Color": "Manual", "Medida": "160", "Nota": "Local"}
    merged, owned = _merge_imported_attributes(existing, {"Medida": "190"},
                                               {"Color": "Blanco", "Medida": "160"}, {"color"})
    assert merged == {"Color": "Manual", "Medida": "190", "Nota": "Local"}
    assert owned == {"Medida": "190"}


def test_deselection_removes_only_unchanged_imported_values():
    merged, owned = _merge_imported_attributes(
        {"Color": "Blanco", "SKU": "SKU-1", "Material": "Manual"}, {},
        {"Color": "Blanco", "Material": "Algodón"}, {"COLOR", "Material"})
    assert merged == {"SKU": "SKU-1", "Material": "Manual"}
    assert owned == {}
    legacy, _ = _merge_imported_attributes({"Color": "Manual"}, {}, {}, {"Color"})
    assert legacy == {"Color": "Manual"}


def test_redetection_keeps_choices_for_keys_missing_from_sample():
    canonical = "product.attributes.props"
    mapping = {canonical: "props[]"}
    keys, selected = _retain_unseen_attribute_choices(
        {canonical: ["Color", "Medida", "Material"]}, {canonical: ["Medida", "Material"]},
        mapping, {canonical: ["medida", "Nuevo"]}, {canonical: ["medida"]}, mapping)
    assert keys[canonical] == ["medida", "Nuevo", "Color", "Material"]
    assert selected[canonical] == ["medida", "Material"]
