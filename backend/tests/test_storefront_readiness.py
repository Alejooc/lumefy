from app.services.storefront_readiness import summarize_payment_readiness


def test_sandbox_gateway_does_not_mean_ready_for_real_sales():
    result = summarize_payment_readiness([True])

    assert result["ready"] is False
    assert result["sandbox_ready"] is True
    assert result["sandbox_payment_gateways"] == 1
    assert result["production_payment_gateways"] == 0
    assert "sandbox" in result["payment_issue"]


def test_production_gateway_means_ready_and_sandbox_can_coexist():
    result = summarize_payment_readiness([True, False, False])

    assert result["ready"] is True
    assert result["sandbox_ready"] is True
    assert result["enabled_payment_gateways"] == 3
    assert result["production_payment_gateways"] == 2
    assert result["payment_issue"] is None


def test_no_gateway_is_not_ready_for_either_mode():
    result = summarize_payment_readiness([])

    assert result["ready"] is False
    assert result["sandbox_ready"] is False
    assert "producción" in result["payment_issue"]
