from types import SimpleNamespace

from app.services.integration_catalog_transform import normalize_catalog_rows


def test_flat_variant_transform_groups_rows_and_preserves_unmapped_rows():
    source = SimpleNamespace(configuration={"catalog_transform": {
        "mode": "flat_variants", "parent_path": "item", "variant_name_paths": ["color", "size"],
        "variant_attribute_paths": ["color", "size"],
    }})
    rows = [
        {"item": "A", "id": "a-blue", "sku": "A-B", "color": "Azul", "size": "M"},
        {"item": None, "id": "unmapped", "sku": "X"},
        {"item": "B", "id": "b-red", "sku": "B-R", "color": "Rojo", "size": "S"},
        {"item": "A", "id": "a-green", "sku": "A-G", "color": "Verde", "size": "L"},
    ]

    result = normalize_catalog_rows(source, rows)

    assert [row["id"] for row in result] == ["unmapped", "A", "B"]
    assert [variant["id"] for variant in result[1]["variants"]] == ["a-blue", "a-green"]
    assert result[1]["variants"][1]["name"] == "Verde / L"
    assert result[1]["variants"][1]["attributes"] == {"color": "Verde", "size": "L"}


def test_flat_variant_transform_is_opt_in_and_keeps_original_rows():
    rows = [{"id": "already-nested", "variants": [{"id": "v-1"}]}]

    assert normalize_catalog_rows(SimpleNamespace(configuration={}), rows) is rows
