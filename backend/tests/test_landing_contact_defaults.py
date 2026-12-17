from app.schemas.landing import LandingConfig


def test_public_landing_does_not_invent_contact_details():
    contact = LandingConfig().contact

    assert contact.email is None
    assert contact.phone is None
    assert contact.address is None


def test_public_landing_preserves_explicit_contact_details():
    config = LandingConfig.model_validate({
        "contact": {
            "email": "contact@example.test",
            "phone": "+57 300 000 0000",
            "address": "Bogotá",
        }
    })

    assert config.contact.email == "contact@example.test"
    assert config.contact.phone == "+57 300 000 0000"
    assert config.contact.address == "Bogotá"
