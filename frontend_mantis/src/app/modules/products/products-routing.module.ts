import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { ProductListComponent } from './product-list/product-list.component';
import { ProductImportComponent } from './product-import/product-import.component';
import { ProductFormComponent } from './product-form/product-form.component';
import { PermissionGuard } from 'src/app/core/permission.guard';
import { productFormCanDeactivate } from './product-form/product-form.guard';

const routes: Routes = [
    {
        path: '',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'view_products' },
        component: ProductListComponent
    },
    {
        path: 'create',
        canActivate: [PermissionGuard],
        canDeactivate: [productFormCanDeactivate],
        data: { requiredPermission: 'manage_inventory' },
        component: ProductFormComponent
    },
    {
        path: 'edit/:id',
        canActivate: [PermissionGuard],
        canDeactivate: [productFormCanDeactivate],
        data: { requiredPermission: 'manage_inventory' },
        component: ProductFormComponent
    },
    {
        path: 'import',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_inventory' },
        component: ProductImportComponent
    }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class ProductsRoutingModule { }
