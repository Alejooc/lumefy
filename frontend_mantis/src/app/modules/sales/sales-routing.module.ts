import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { SalesListComponent } from './sales-list/sales-list.component';
import { SalesFormComponent } from './sales-form/sales-form.component';
import { SalesViewComponent } from './sales-view/sales-view.component';
import { PermissionGuard } from 'src/app/core/permission.guard';

const routes: Routes = [
    {
        path: '',
        children: [
            { path: '', component: SalesListComponent },
            { path: 'quote', canActivate: [PermissionGuard], data: { requiredPermission: 'create_sales' }, component: SalesFormComponent, canDeactivate: [(component: SalesFormComponent) => component.canDeactivate()] },
            { path: 'order', canActivate: [PermissionGuard], data: { requiredPermission: 'create_sales' }, component: SalesFormComponent, canDeactivate: [(component: SalesFormComponent) => component.canDeactivate()] },
            { path: 'edit/:id', canActivate: [PermissionGuard], data: { requiredPermission: 'manage_sales' }, component: SalesFormComponent, canDeactivate: [(component: SalesFormComponent) => component.canDeactivate()] },
            { path: 'view/:id', component: SalesViewComponent }
        ]
    }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class SalesRoutingModule { }
