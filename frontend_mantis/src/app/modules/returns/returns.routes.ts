import { Routes } from '@angular/router';
import { PermissionGuard } from '../../core/permission.guard';

export const routes: Routes = [
    {
        path: '',
        loadComponent: () => import('./return-list/return-list.component').then(c => c.ReturnListComponent)
    },
    {
        path: 'new',
        canActivate: [PermissionGuard],
        data: { requiredPermission: 'manage_sales' },
        loadComponent: () => import('./return-form/return-form.component').then(c => c.ReturnFormComponent)
    },
    {
        path: 'view/:id',
        loadComponent: () => import('./return-view/return-view.component').then(c => c.ReturnViewComponent)
    }
];
