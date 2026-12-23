import unittest
from unittest.mock import AsyncMock
from inspect import signature
from types import SimpleNamespace
from uuid import uuid4

from fastapi import HTTPException

from app.api.v1.endpoints.companies import read_current_company, read_current_company_billing, update_current_company
from app.api.v1.endpoints.storefront import get_storefront_operation_exceptions, read_storefronts, resolve_late_payment_alert, update_storefront
from app.api.v1.endpoints.storefront_coupons import create_coupon, list_coupons
from app.api.v1.endpoints.storefront_promotions import create_promotion, list_promotions
from app.api.v1.endpoints.products import bulk_publish_products, read_ecommerce_publishable_products
from app.schemas.product import ProductPublishableItem
from app.core import auth
from app.core.permissions import PermissionChecker


class CompanyAccessTests(unittest.TestCase):
    def test_storefront_endpoints_enforce_read_and_scoped_write_capabilities(self):
        def permission(endpoint):
            dependency = signature(endpoint).parameters["current_user"].default.dependency
            self.assertIsInstance(dependency, PermissionChecker)
            return dependency.required_permission

        self.assertEqual(permission(read_storefronts), "view_storefront")
        self.assertEqual(permission(get_storefront_operation_exceptions), "view_storefront")
        self.assertEqual(permission(update_storefront), "manage_storefront")
        self.assertEqual(permission(resolve_late_payment_alert), "manage_storefront")
        self.assertEqual(permission(list_coupons), "view_storefront")
        self.assertEqual(permission(create_coupon), "manage_storefront_promotions")
        self.assertEqual(permission(list_promotions), "view_storefront")
        self.assertEqual(permission(create_promotion), "manage_storefront_promotions")
        self.assertEqual(permission(read_ecommerce_publishable_products), "manage_storefront_content")
        self.assertEqual(permission(bulk_publish_products), "manage_storefront_content")
        self.assertEqual(
            set(ProductPublishableItem.model_fields),
            {"id", "name", "sku", "price", "is_published"},
        )

    def test_all_tenant_users_can_load_their_company_context(self):
        dependency = signature(read_current_company).parameters["current_user"].default.dependency
        self.assertIs(dependency, auth.get_current_user)

    def test_only_company_administrators_can_update_company_data(self):
        dependency = signature(update_current_company).parameters["current_user"].default.dependency
        self.assertIsInstance(dependency, PermissionChecker)
        self.assertEqual(dependency.required_permission, "manage_company")

    def test_all_tenant_users_can_read_only_their_billing_history(self):
        dependency = signature(read_current_company_billing).parameters["current_user"].default.dependency
        self.assertIs(dependency, auth.get_current_user)

    def test_permission_checker_allows_only_the_declared_tenant_permission(self):
        checker = PermissionChecker("manage_inventory")
        authorized = SimpleNamespace(
            is_superuser=False,
            company_id=uuid4(),
            role=SimpleNamespace(permissions={"view_inventory": True, "manage_inventory": True}),
        )
        denied = SimpleNamespace(
            is_superuser=False,
            company_id=uuid4(),
            role=SimpleNamespace(permissions={"view_inventory": True, "manage_inventory": False}),
        )

        self.assertIs(checker(authorized), authorized)
        with self.assertRaises(HTTPException) as context:
            checker(denied)
        self.assertEqual(context.exception.status_code, 403)

    def test_storefront_roles_support_scoped_edits_without_company_management(self):
        company_id = uuid4()
        promotions_editor = SimpleNamespace(
            is_superuser=False,
            company_id=company_id,
            role=SimpleNamespace(permissions={"manage_storefront_promotions": True}),
        )
        PermissionChecker("view_storefront")(promotions_editor)
        PermissionChecker("manage_storefront_promotions")(promotions_editor)
        with self.assertRaises(HTTPException):
            PermissionChecker("manage_storefront_payments")(promotions_editor)
        with self.assertRaises(HTTPException):
            PermissionChecker("manage_storefront")(promotions_editor)

    def test_legacy_company_manager_keeps_storefront_access_during_permission_rollout(self):
        legacy_manager = SimpleNamespace(
            is_superuser=False,
            company_id=uuid4(),
            role=SimpleNamespace(permissions={"manage_company": True}),
        )
        for permission in (
            "view_storefront",
            "manage_storefront",
            "manage_storefront_content",
            "manage_storefront_promotions",
            "manage_storefront_payments",
        ):
            with self.subTest(permission=permission):
                self.assertIs(PermissionChecker(permission)(legacy_manager), legacy_manager)

    def test_client_read_permission_is_read_only_and_legacy_managers_keep_access(self):
        reader = SimpleNamespace(
            is_superuser=False,
            company_id=uuid4(),
            role=SimpleNamespace(permissions={"view_clients": True}),
        )
        self.assertIs(PermissionChecker("view_clients")(reader), reader)
        with self.assertRaises(HTTPException) as context:
            PermissionChecker("manage_clients")(reader)
        self.assertEqual(context.exception.status_code, 403)

        legacy_manager = SimpleNamespace(
            is_superuser=False,
            company_id=uuid4(),
            role=SimpleNamespace(permissions={"manage_clients": True}),
        )
        self.assertIs(PermissionChecker("view_clients")(legacy_manager), legacy_manager)

    def test_tenant_all_shortcut_does_not_grant_global_saas_access(self):
        checker = PermissionChecker("manage_saas")
        tenant_admin = SimpleNamespace(
            is_superuser=False,
            company_id=uuid4(),
            role=SimpleNamespace(permissions={"all": True}),
        )

        with self.assertRaises(HTTPException) as context:
            checker(tenant_admin)
        self.assertEqual(context.exception.status_code, 403)

    def test_platform_admin_needs_company_context_for_tenant_operations(self):
        tenant_checker = PermissionChecker("view_inventory")
        platform_admin = SimpleNamespace(is_superuser=True, company_id=None, role=None)

        with self.assertRaises(HTTPException) as context:
            tenant_checker(platform_admin)
        self.assertEqual(context.exception.status_code, 403)
        self.assertIs(PermissionChecker("manage_saas")(platform_admin), platform_admin)


class StorefrontPublishableCatalogTests(unittest.IsolatedAsyncioTestCase):
    async def test_storefront_content_role_receives_only_safe_catalog_projection(self):
        from app.api.v1.endpoints.products import read_ecommerce_publishable_products

        company_id = uuid4()
        storefront_id = uuid4()
        product_id = uuid4()
        result = SimpleNamespace(all=lambda: [(product_id, "Café", "CAFE-1", 25000, None)])
        db = SimpleNamespace(
            scalar=AsyncMock(return_value=SimpleNamespace(id=storefront_id)),
            execute=AsyncMock(return_value=result),
        )
        current_user = SimpleNamespace(company_id=company_id)

        items = await read_ecommerce_publishable_products(
            storefront_id=storefront_id,
            db=db,
            current_user=current_user,
        )

        self.assertEqual(len(items), 1)
        self.assertEqual(items[0].model_dump(), {
            "id": product_id,
            "name": "Café",
            "sku": "CAFE-1",
            "price": 25000,
            "is_published": False,
        })
        query = str(db.execute.await_args.args[0])
        self.assertIn("products.company_id", query)
        self.assertIn("products.is_active", query)
        self.assertIn("products.sale_ok", query)
        self.assertNotIn("products.cost", query)


if __name__ == "__main__":
    unittest.main()
