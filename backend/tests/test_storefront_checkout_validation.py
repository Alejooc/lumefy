import unittest

from app.services.storefront_checkout_validation import checkout_details_error


class StorefrontCheckoutValidationTests(unittest.TestCase):
    def details(self, **overrides):
        values = {
            "customer_name": "Ada",
            "customer_email": "ada@example.com",
            "address_line1": "1 Main St",
            "payment_provider": "cod",
            "account_required": False,
            "account_email": None,
            "phone_required": False,
            "customer_phone": None,
        }
        values.update(overrides)
        return checkout_details_error(**values)

    def test_guest_checkout_accepts_complete_details(self):
        self.assertIsNone(self.details())

    def test_required_fields_keep_api_error_order_and_messages(self):
        cases = (
            ({"customer_name": "", "customer_email": "", "address_line1": "", "payment_provider": ""}, "Customer full name is required"),
            ({"customer_email": "", "address_line1": "", "payment_provider": ""}, "Customer email is required"),
            ({"address_line1": "", "payment_provider": ""}, "Shipping address is required"),
            ({"payment_provider": ""}, "Payment provider is required"),
            ({"account_required": True}, "Inicia sesión o crea una cuenta para completar esta compra"),
            ({"account_email": "other@example.com"}, "El correo del checkout debe coincidir con tu cuenta"),
            ({"phone_required": True}, "Este checkout requiere un teléfono de contacto"),
        )
        for overrides, message in cases:
            with self.subTest(message=message):
                self.assertEqual(self.details(**overrides), message)

    def test_customer_email_match_is_case_insensitive(self):
        self.assertIsNone(self.details(account_required=True, account_email="ADA@example.com"))


if __name__ == "__main__":
    unittest.main()
