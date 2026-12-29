import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { PickingComponent, pickingCanDeactivate } from './picking/picking.component';
import { PackingComponent } from './packing/packing.component';
import { PermissionGuard } from 'src/app/core/permission.guard';

const routes: Routes = [
    {
        path: 'board',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'view_sales' },
        loadComponent: () => import('../inventory/logistics-board/logistics-board.component').then(m => m.LogisticsBoardComponent)
    },
    {
        path: 'picking',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_sales' },
        loadComponent: () => import('../inventory/picking-list/picking-list.component').then(m => m.PickingListComponent)
    },
    {
        path: 'picking/print/:id',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_sales' },
        loadComponent: () => import('../inventory/picking-print/picking-print.component').then(m => m.PickingPrintComponent)
    },
    {
        path: 'picking/:id',
        canActivate: [PermissionGuard],
        canDeactivate: [pickingCanDeactivate],
        data: { requiredPermission: 'manage_sales' },
        component: PickingComponent
    },
    {
        path: 'packing/:id',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_sales' },
        component: PackingComponent
    },
    {
        path: 'package-types',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_sales' },
        loadComponent: () => import('./package-types/package-types.component').then(m => m.PackageTypesComponent)
    }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class LogisticsRoutingModule { }
