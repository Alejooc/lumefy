import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { InventoryListComponent } from './inventory-list/inventory-list.component';

import { InventoryMovementComponent } from './inventory-movement/inventory-movement.component';
import { InventoryHistoryComponent } from './inventory-history/inventory-history.component';
import { PermissionGuard } from 'src/app/core/permission.guard';
import { panelUnsavedGuard } from '../../theme/shared/components/panel-unsaved.guard';
import type { InventoryTransfersComponent } from './inventory-transfers/inventory-transfers.component';

const routes: Routes = [
    {
        path: '',
        component: InventoryListComponent
    },
    {
        path: 'lots',
        loadComponent: () => import('./inventory-lots/inventory-lots.component').then(m => m.InventoryLotsComponent)
    },
    {
        path: 'warehouses',
        loadComponent: () => import('./inventory-warehouses/inventory-warehouses.component').then(m => m.InventoryWarehousesComponent)
    },
    {
        path: 'movement',
        canActivate: [PermissionGuard],
        canDeactivate: [panelUnsavedGuard],
        data: { requiredPermission: 'manage_inventory' },
        component: InventoryMovementComponent
    },
    {
        path: 'transfers',
        canDeactivate: [(component: InventoryTransfersComponent) => component.canDeactivate()],
        loadComponent: () => import('./inventory-transfers/inventory-transfers.component').then(m => m.InventoryTransfersComponent)
    },
    {
        path: 'history/:productId',
        component: InventoryHistoryComponent
    },
    {
        path: 'picking',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_sales' },
        loadComponent: () => import('./picking-list/picking-list.component').then(m => m.PickingListComponent)
    },
    {
        path: 'picking/print/:id',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_sales' },
        loadComponent: () => import('./picking-print/picking-print.component').then(m => m.PickingPrintComponent)
    },
    {
        path: 'stock-take',
        loadComponent: () => import('./stock-take-list/stock-take-list.component').then(m => m.StockTakeListComponent)
    },
    {
        path: 'stock-take/:id',
        canDeactivate: [panelUnsavedGuard],
        loadComponent: () => import('./stock-take-form/stock-take-form.component').then(m => m.StockTakeFormComponent)
    },
    {
        path: 'logistics-board',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'view_sales' },
        loadComponent: () => import('./logistics-board/logistics-board.component').then(m => m.LogisticsBoardComponent)
    }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class InventoryRoutingModule { }
