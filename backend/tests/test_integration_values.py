from app.services.integration_values import as_bool, as_choice, as_float, as_text


def test_provider_scalar_values_normalize_common_formats():
    assert as_float("1,25") == 1.25
    assert as_float("bad", 3.0) == 3.0
    assert as_bool(" SÍ ") is True
    assert as_bool("INACTIVO") is False
    assert as_bool("unknown", True) is True
    assert as_text({"label": " Color ", "value": "Azul"}) == "Color"
    assert as_text({"id": {"nested": 1}}) is None
    assert as_choice({"name": "activo"}, {"ACTIVE", "ACTIVO"}) == "ACTIVO"
    assert as_choice("unsupported", {"ACTIVE"}) is None
