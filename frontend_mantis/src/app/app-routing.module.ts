// angular import
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';

// Project import
import { AdminLayout } from './theme/layouts/admin-layout/admin-layout.component';
import { GuestLayoutComponent } from './theme/layouts/guest-layout/guest-layout.component';
import { LandingLayout } from './theme/layouts/landing-layout/landing-layout';
import { AuthGuard } from './core/auth.guard';
import { GuestGuard } from './core/guest.guard';
import { SuperuserGuard } from './core/superuser.guard';
import { platformReviewGuard } from './core/platform-review.guard';
import { TenantGuard } from './core/tenant.guard';
import { PosAccessGuard } from './core/pos-access.guard';
import { AppAccessGuard } from './core/app-access.guard';
import { PermissionGuard } from './core/permission.guard';

const routes: Routes = [
  {
    path: '',
    component: LandingLayout,
    children: [
      {
        path: '',
        loadChildren: () => import('./demo/pages/landing/landing-module').then(m => m.LandingModule)
      }
    ]
  },
  {
    path: '',
    component: GuestLayoutComponent,
    canActivate: [GuestGuard],
    children: [
      {
        path: 'login',
        loadComponent: () => import('./demo/pages/authentication/auth-login/auth-login.component').then((c) => c.AuthLoginComponent)
      },
      {
        path: 'forgot-password',
        loadComponent: () =>
          import('./demo/pages/authentication/auth-forgot-password/auth-forgot-password.component').then((c) => c.AuthForgotPasswordComponent)
      },
      {
        path: 'reset-password',
        loadComponent: () =>
          import('./demo/pages/authentication/auth-reset-password/auth-reset-password.component').then((c) => c.AuthResetPasswordComponent)
      },
      {
        path: 'register',
        loadComponent: () =>
          import('./demo/pages/authentication/auth-register/auth-register.component').then((c) => c.AuthRegisterComponent)
      }
    ]
  },
  {
    path: 'apps/store',
    canActivate: [AuthGuard, TenantGuard, PermissionGuard],
    data: { requiredPermission: 'manage_company' },
    loadComponent: () => import('./modules/apps/app-store.component').then((c) => c.AppStoreComponent)
  },
  {
    path: 'apps/installed/:slug',
    canActivate: [AuthGuard, TenantGuard, PermissionGuard],
    data: { requiredPermission: 'manage_company' },
    loadComponent: () => import('./modules/apps/app-installed-detail.component').then((c) => c.AppInstalledDetailComponent)
  },
  {
    path: 'pos',
    canActivate: [AuthGuard, TenantGuard, PosAccessGuard],
    loadComponent: () => import('./modules/pos/pos.component').then((c) => c.PosComponent)
  },
  {
    path: '',
    component: AdminLayout,
    canActivate: [AuthGuard],
    children: [
      {
        path: 'dashboard',
        redirectTo: 'dashboard/default',
        pathMatch: 'full'
      },
      {
        path: 'dashboard/default',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_dashboard' },
        loadComponent: () => import('./demo/dashboard/default/default.component').then((c) => c.DefaultComponent)
      },
      {
        path: 'management/branches',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'manage_settings' },
        loadChildren: () => import('./modules/branches/branches.module').then(m => m.BranchesModule)
      },
      {
        path: 'branches',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'manage_settings' },
        loadChildren: () => import('./modules/branches/branches.module').then(m => m.BranchesModule)
      },
      {
        path: 'products',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_products' },
        loadChildren: () => import('./modules/products/products.module').then((m) => m.ProductsModule)
      },
      {
        path: 'categories',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_products' },
        loadChildren: () => import('./modules/categories/categories.module').then((m) => m.CategoriesModule)
      },
      {
        path: 'inventory',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_inventory' },
        loadChildren: () => import('./modules/inventory/inventory.module').then((m) => m.InventoryModule)
      },
      {
        path: 'reports',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_reports' },
        loadChildren: () => import('./modules/reports/reports.module').then((m) => m.ReportsModule)
      },
      {
        path: 'clients',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredAnyPermission: ['view_clients', 'manage_clients'] },
        loadChildren: () => import('./modules/clients/clients-module').then((m) => m.ClientsModule)
      },
      {
        path: 'crm',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'manage_clients' },
        loadComponent: () => import('./modules/crm/crm-pipeline.component').then((c) => c.CrmPipelineComponent)
      },
      { path: 'manufacturing', canActivate: [TenantGuard, PermissionGuard], data: { requiredPermission: 'manage_inventory' }, loadComponent: () => import('./modules/manufacturing/manufacturing.component').then(c => c.ManufacturingComponent) },
      {
        path: 'users',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'manage_users' },
        loadChildren: () => import('./modules/users/users-module').then((m) => m.UsersModule)
      },
      {
        path: 'purchasing',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredAnyPermission: ['view_inventory', 'view_products'] },
        loadChildren: () => import('./modules/purchasing/purchasing.module').then(m => m.PurchasingModule)
      },
      {
        path: 'sales',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_sales' },
        loadChildren: () => import('./modules/sales/sales.module').then(m => m.SalesModule)
      },
      {
        path: 'returns',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_sales' },
        loadChildren: () => import('./modules/returns/returns.routes').then(m => m.routes)
      },
      {
        path: 'invoices',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredAnyPermission: ['manage_sales', 'manage_inventory', 'manage_company'] },
        loadComponent: () => import('./modules/invoices/invoice-list.component').then(c => c.InvoiceListComponent)
      },
      {
        path: 'logistics',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredAnyPermission: ['view_sales', 'manage_sales'] },
        loadChildren: () => import('./modules/logistics/logistics.module').then((m) => m.LogisticsModule)
      },
      {
        path: 'audit',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_reports' },
        loadComponent: () => import('./modules/audit/audit-list/audit-list.component').then((m) => m.AuditListComponent)
      },
      {
        path: 'admin',
        canActivate: [SuperuserGuard],
        loadChildren: () => import('./modules/admin/admin.module').then(m => m.AdminModule)
      },
      {
        path: 'brands',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_products' },
        loadComponent: () => import('./modules/brands/brand-list.component').then(c => c.BrandListComponent)
      },
      {
        path: 'units-of-measure',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'view_products' },
        loadComponent: () => import('./modules/units-of-measure/uom-list.component').then(c => c.UomListComponent)
      },
      {
        path: 'company/profile',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'manage_company' },
        loadComponent: () => import('./modules/company/company-profile.component').then(c => c.CompanyProfileComponent)
      },
      {
        path: 'settings/health',
        canActivate: [SuperuserGuard],
        loadComponent: () => import('./modules/settings/system-health.component').then((c) => c.SystemHealthComponent)
      },
      {
        path: 'settings/database',
        canActivate: [SuperuserGuard],
        loadComponent: () => import('./modules/settings/database-stats/database-stats.component').then((c) => c.DatabaseStatsComponent)
      },
      {
        path: 'profile',
        loadChildren: () => import('./modules/profile/profile.module').then(m => m.ProfileModule)
      },
      {
        path: 'billing',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'manage_company' },
        loadChildren: () => import('./modules/billing/billing.module').then(m => m.BillingModule)
      },
      {
        path: 'integrations',
        canActivate: [TenantGuard, PermissionGuard],
        data: { requiredPermission: 'manage_company' },
        loadComponent: () => import('./modules/integrations/integration-list.component').then((c) => c.IntegrationListComponent)
      },
      {
        path: 'access-denied',
        loadComponent: () => import('./core/access-denied.component').then((c) => c.AccessDeniedComponent)
      },
      {
        path: 'apps/installed/:slug/connections',
        canActivate: [TenantGuard, PermissionGuard, AppAccessGuard],
        data: { requiredPermission: 'manage_company' },
        loadComponent: () => import('./modules/integrations/integration-list.component').then((c) => c.IntegrationListComponent)
      },
      {
        path: 'apps/developers',
        canActivate: [platformReviewGuard],
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        loadComponent: () => import('./modules/apps/developer-portal.component').then((c) => c.DeveloperPortalComponent)
      },
      {
        path: 'apps/admin',
        canActivate: [SuperuserGuard],
        loadComponent: () => import('./modules/apps/app-admin-catalog.component').then((c) => c.AppAdminCatalogComponent)
      },
      {
        path: 'commerce',
        canActivate: [TenantGuard, PermissionGuard, AppAccessGuard],
        data: { appSlug: 'ecommerce', requiredPermission: 'view_storefront' },
        loadChildren: () => import('./modules/apps/ecommerce.routes').then((m) => m.routes)
      },
      {
        path: 'apps/ecommerce',
        canActivate: [TenantGuard, PermissionGuard, AppAccessGuard],
        data: { appSlug: 'ecommerce', requiredPermission: 'view_storefront' },
        loadChildren: () => import('./modules/apps/ecommerce.routes').then((m) => m.routes)
      },
      {
        path: '**',
        loadComponent: () => import('./demo/pages/not-found/not-found.component').then((c) => c.NotFoundComponent)
      }
    ]
  },
  {
    path: '**',
    redirectTo: 'login'
  }
];

@NgModule({
  imports: [RouterModule.forRoot(routes)],
  exports: [RouterModule]
})
export class AppRoutingModule { }
