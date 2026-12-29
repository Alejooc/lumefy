import { panelUnsavedGuard } from '../../theme/shared/components/panel-unsaved.guard';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { CategoryListComponent } from './category-list/category-list.component';
import { CategoryFormComponent } from './category-form/category-form.component';
import { PermissionGuard } from '../../core/permission.guard';

const routes: Routes = [
  {
    path: '',
    canActivate: [PermissionGuard],
    data: { requiredPermission: 'view_products' },
    component: CategoryListComponent
  },
  {
    path: 'create',
    canActivate: [PermissionGuard],
    data: { requiredPermission: 'manage_inventory' },
    canDeactivate: [panelUnsavedGuard],
    component: CategoryFormComponent
  },
  {
    path: 'edit/:id',
    canActivate: [PermissionGuard],
    data: { requiredPermission: 'manage_inventory' },
    canDeactivate: [panelUnsavedGuard],
    component: CategoryFormComponent
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class CategoriesRoutingModule { }
