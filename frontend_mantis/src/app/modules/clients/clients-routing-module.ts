import { panelUnsavedGuard } from '../../theme/shared/components/panel-unsaved.guard';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { ClientListComponent } from './client-list/client-list';
import { ClientFormComponent } from './client-form/client-form';

import { ClientViewComponent } from './client-view/client-view.component';
import { PermissionGuard } from '../../core/permission.guard';

const routes: Routes = [
  {
    path: '',
    component: ClientListComponent
  },
  {
    path: 'new',
    canActivate: [PermissionGuard],
    data: { requiredPermission: 'manage_clients' },
    canDeactivate: [panelUnsavedGuard],
    component: ClientFormComponent
  },
  {
    path: 'edit/:id',
    canActivate: [PermissionGuard],
    data: { requiredPermission: 'manage_clients' },
    canDeactivate: [panelUnsavedGuard],
    component: ClientFormComponent
  },
  {
    path: 'view/:id',
    component: ClientViewComponent
  }
];

@NgModule({
  imports: [RouterModule.forChild(routes)],
  exports: [RouterModule]
})
export class ClientsRoutingModule { }
