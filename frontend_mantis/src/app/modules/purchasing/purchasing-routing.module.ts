import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SupplierListComponent } from './supplier-list/supplier-list.component';
import { SupplierFormComponent } from './supplier-form/supplier-form.component';
import { PurchaseListComponent } from './purchase-list/purchase-list.component';
import { PurchaseFormComponent } from './purchase-form/purchase-form.component';
import { PurchaseViewComponent } from './purchase-view/purchase-view.component';
import { PriceListListComponent } from './pricelist-list/pricelist-list.component';
import { PriceListFormComponent } from './pricelist-form/pricelist-form.component';

import { SupplierViewComponent } from './supplier-view/supplier-view.component';
import { PurchaseRequestsComponent } from './purchase-requests/purchase-requests.component';
import { PermissionGuard } from 'src/app/core/permission.guard';
import { panelUnsavedGuard } from '../../theme/shared/components/panel-unsaved.guard';

const routes: Routes = [
    {
        path: '',
        children: [
            {
                path: 'suppliers',
                canActivate: [PermissionGuard],
                data: { requiredPermission: 'view_products' },
                component: SupplierListComponent
            },
            {
                path: 'suppliers/add',
                canActivate: [PermissionGuard],
                canDeactivate: [panelUnsavedGuard],
                data: { requiredPermission: 'manage_inventory' },
                component: SupplierFormComponent
            },
            {
                path: 'suppliers/edit/:id',
                canActivate: [PermissionGuard],
                canDeactivate: [panelUnsavedGuard],
                data: { requiredPermission: 'manage_inventory' },
                component: SupplierFormComponent
            },
            {
                path: 'suppliers/view/:id',
                canActivate: [PermissionGuard],
                data: { requiredPermission: 'view_products' },
                component: SupplierViewComponent
            },
            {
                path: 'requests',
                canActivate: [PermissionGuard],
                data: { requiredPermission: 'manage_inventory' },
                component: PurchaseRequestsComponent
            },
            {
                path: 'orders',
                canActivate: [PermissionGuard],
                data: { requiredPermission: 'view_inventory' },
                component: PurchaseListComponent
            },
            {
                path: 'orders/add',
                canActivate: [PermissionGuard],
                  canDeactivate: [(component: PurchaseFormComponent) => component.canDeactivate()],
                data: { requiredPermission: 'manage_inventory' },
                component: PurchaseFormComponent
            },
            {
                path: 'orders/view/:id',
                canActivate: [PermissionGuard],
                data: { requiredPermission: 'view_inventory' },
                component: PurchaseViewComponent
            },
            {
                path: 'pricelists',
                canActivate: [PermissionGuard],
                data: { requiredPermission: 'manage_inventory' },
                component: PriceListListComponent
            },
            {
                path: 'pricelists/add',
                canActivate: [PermissionGuard],
                data: { requiredPermission: 'manage_inventory' },
                canDeactivate: [panelUnsavedGuard],
                component: PriceListFormComponent
            },
            {
                path: 'pricelists/edit/:id',
                canActivate: [PermissionGuard],
                data: { requiredPermission: 'manage_inventory' },
                canDeactivate: [panelUnsavedGuard],
                component: PriceListFormComponent
            }
        ]
    }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class PurchasingRoutingModule { }
