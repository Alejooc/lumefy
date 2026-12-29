import { panelUnsavedGuard } from '../../theme/shared/components/panel-unsaved.guard';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { UserListComponent } from './user-list/user-list';
import { UserFormComponent } from './user-form/user-form';
import { RoleManagementComponent } from './role-management/role-management.component';
import { PermissionGuard } from '../../core/permission.guard';

const routes: Routes = [
  { path: '', component: UserListComponent, canActivate: [PermissionGuard], data: { requiredPermission: 'manage_users' } },
  { path: 'roles', component: RoleManagementComponent, canActivate: [PermissionGuard], data: { requiredPermissions: ['manage_users', 'manage_company'] } },
  { path: 'new', component: UserFormComponent, canDeactivate: [panelUnsavedGuard], canActivate: [PermissionGuard], data: { requiredPermission: 'manage_users' } },
  { path: 'edit/:id', component: UserFormComponent, canDeactivate: [panelUnsavedGuard], canActivate: [PermissionGuard], data: { requiredPermission: 'manage_users' } }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class UsersRoutingModule { }
