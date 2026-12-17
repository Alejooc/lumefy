import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { CategoryListComponent } from './category-list/category-list.component';
import { CategoryFormComponent } from './category-form/category-form.component';
import { PermissionGuard } from '../../core/permission.guard';

const routes: Routes = [
  {
    path: '',
    component: CategoryListComponent
  },
  {
    path: 'create',
    canActivate: [PermissionGuard],
    data: { requiredPermission: 'manage_inventory' },
    component: CategoryFormComponent
  },
  {
    path: 'edit/:id',
    canActivate: [PermissionGuard],
    data: { requiredPermission: 'manage_inventory' },
    component: CategoryFormComponent
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class CategoriesRoutingModule { }
