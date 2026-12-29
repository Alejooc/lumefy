import { Routes } from '@angular/router';
import { panelUnsavedGuard } from '../../theme/shared/components/panel-unsaved.guard';
import { PermissionGuard } from '../../core/permission.guard';

export const routes: Routes = [
  {
    path: '',
    loadComponent: () => import('./ecommerce/ecommerce-shell.component').then((c) => c.EcommerceShellComponent),
    children: [
      {
        path: '',
        loadComponent: () => import('./ecommerce/ecommerce-overview.component').then((c) => c.EcommerceOverviewComponent)
      },
      {
        path: 'settings',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront' },
        loadComponent: () => import('./ecommerce/ecommerce-settings.component').then((c) => c.EcommerceSettingsComponent)
      },
      {
        path: 'store',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront' },
        loadComponent: () => import('./ecommerce/ecommerce-settings.component').then((c) => c.EcommerceSettingsComponent)
      },
      {
        path: 'branding',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-branding.component').then((c) => c.EcommerceBrandingComponent)
      },
      {
        path: 'home',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        // Keep the old form reachable during the controlled rollout. The
        // navigation entry points to /apps/ecommerce/design, which uses the visual editor.
        loadComponent: () => import('./ecommerce/ecommerce-home.component').then((c) => c.EcommerceHomeComponent)
      },
      {
        path: 'design/product',
        canDeactivate: [panelUnsavedGuard],
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-product-template-editor.component').then((c) => c.EcommerceProductTemplateEditorComponent)
      },
      {
        path: 'design/collection',
        canDeactivate: [panelUnsavedGuard],
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-collection-template-editor.component').then((c) => c.EcommerceCollectionTemplateEditorComponent)
      },
      {
        path: 'design/search',
        canDeactivate: [panelUnsavedGuard],
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content', templateKey: 'search' },
        loadComponent: () => import('./ecommerce/ecommerce-collection-template-editor.component').then((c) => c.EcommerceCollectionTemplateEditorComponent)
      },
      {
        path: 'design/cart',
        canDeactivate: [panelUnsavedGuard],
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-cart-template-editor.component').then((c) => c.EcommerceCartTemplateEditorComponent)
      },
      {
        path: 'design/pages',
        canDeactivate: [panelUnsavedGuard],
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-pages-template-editor.component').then((c) => c.EcommercePagesTemplateEditorComponent)
      },
      {
        path: 'design',
        canDeactivate: [panelUnsavedGuard],
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-visual-editor.component').then((c) => c.EcommerceVisualEditorComponent)
      },
      {
        path: 'home-legacy',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-home.component').then((c) => c.EcommerceHomeComponent)
      },
      {
        path: 'checkout',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_payments' },
        loadComponent: () => import('./ecommerce/ecommerce-checkout.component').then((c) => c.EcommerceCheckoutComponent)
      },
      {
        path: 'logistics',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront' },
        loadComponent: () => import('./ecommerce/ecommerce-logistics.component').then((c) => c.EcommerceLogisticsComponent)
      },
      {
        path: 'seo',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-seo.component').then((c) => c.EcommerceSeoComponent)
      },
      {
        path: 'products',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-products.component').then((c) => c.EcommerceProductsComponent)
      },
      {
        path: 'collections',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-collections.component').then((c) => c.EcommerceCollectionsComponent)
      },
      {
        path: 'navigation',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_content' },
        loadComponent: () => import('./ecommerce/ecommerce-navigation.component').then((c) => c.EcommerceNavigationComponent)
      },
      {
        path: 'payments',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_payments' },
        loadComponent: () => import('./ecommerce/ecommerce-payments.component').then((c) => c.EcommercePaymentsComponent)
      },
      {
        path: 'coupons',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_promotions' },
        loadComponent: () => import('./ecommerce/ecommerce-coupons.component').then((c) => c.EcommerceCouponsComponent)
      },
      {
        path: 'promotions',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_storefront_promotions' },
        loadComponent: () => import('./ecommerce/ecommerce-promotions.component').then((c) => c.EcommercePromotionsComponent)
      }
    ]
  }
];
