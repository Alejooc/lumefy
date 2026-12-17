import unittest

from app.services.storefront_payment_expiry import (
    describe_ignored_payment_status_update,
    should_ignore_payment_status_update,
)


class PaymentStatusTransitionTests(unittest.TestCase):
    def test_pending_can_progress_to_approval(self):
        self.assertFalse(should_ignore_payment_status_update("pending", "approved"))

    def test_approved_payment_cannot_regress(self):
        self.assertTrue(should_ignore_payment_status_update("approved", "pending"))
        self.assertTrue(should_ignore_payment_status_update("approved_partial", "declined"))

    def test_failed_payment_cannot_reopen_and_late_approval_requires_reconciliation(self):
        self.assertTrue(should_ignore_payment_status_update("declined", "pending"))
        self.assertTrue(should_ignore_payment_status_update("expired", "approved"))

    def test_stock_unavailable_approval_can_retry_only_as_approval(self):
        self.assertTrue(should_ignore_payment_status_update("approved_stock_unavailable", "pending"))
        self.assertFalse(should_ignore_payment_status_update("approved_stock_unavailable", "approved"))

    def test_late_approval_description_requires_reconciliation_and_names_provider(self):
        details = describe_ignored_payment_status_update(
            "expired", "APPROVED_PARTIAL", provider_label="Wompi",
        )

        self.assertTrue(details["needs_reconciliation"])
        self.assertEqual(details["title"], "Pago posterior requiere conciliación")
        self.assertIn("Wompi aprobó", details["description"])
        self.assertIn("conciliación manual", details["description"])

    def test_ignored_non_approval_does_not_request_reconciliation(self):
        details = describe_ignored_payment_status_update("approved", "pending")

        self.assertFalse(details["needs_reconciliation"])
        self.assertEqual(details["title"], "Actualización de pago ignorada")
        self.assertIn("evento fuera de orden", details["description"])


if __name__ == "__main__":
    unittest.main()
