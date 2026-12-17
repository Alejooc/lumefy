from __future__ import annotations


def summarize_payment_readiness(modes: list[bool]) -> dict[str, int | bool | str | None]:
    """Keep sandbox testing distinct from production payment readiness."""
    sandbox_count = sum(1 for is_sandbox in modes if is_sandbox)
    production_count = len(modes) - sandbox_count
    return {
        "sandbox_payment_gateways": sandbox_count,
        "production_payment_gateways": production_count,
        "enabled_payment_gateways": len(modes),
        "ready": production_count > 0,
        "sandbox_ready": sandbox_count > 0,
        "payment_issue": (
            None if production_count else
            "Solo hay formas de pago de prueba (sandbox); configura una pasarela de producción antes de vender."
            if sandbox_count else "Activa y configura al menos una forma de pago de producción."
        ),
    }
