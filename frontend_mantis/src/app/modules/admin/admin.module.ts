import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Routes } from '@angular/router';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { NgApexchartsModule } from 'ng-apexcharts';

import { CompanyListComponent } from './company-list/company-list.component';
import { CompanyFormComponent } from './company-form/company-form.component';
import { AdminDashboardComponent } from './dashboard/admin-dashboard.component';
import { PlanListComponent } from './plan-list/plan-list.component';
import { PlanFormComponent } from './plan-form/plan-form.component';
import { AdminSettingsComponent } from './settings/admin-settings.component';
import { AdminUserListComponent } from './user-list/admin-user-list.component';
import { AdminBillingComponent } from './billing/admin-billing.component';
import { SharedModule } from '../../theme/shared/shared.module';
import { panelUnsavedGuard } from '../../theme/shared/components/panel-unsaved.guard';

const routes: Routes = [
    {
        path: '',
        children: [
            { path: 'dashboard', component: AdminDashboardComponent },
            { path: 'companies', component: CompanyListComponent },
            { path: 'companies/new', component: CompanyFormComponent, canDeactivate: [panelUnsavedGuard] },
            { path: 'companies/edit/:id', component: CompanyFormComponent, canDeactivate: [panelUnsavedGuard] },
            { path: 'plans', component: PlanListComponent },
            { path: 'plans/new', component: PlanFormComponent, canDeactivate: [panelUnsavedGuard] },
            { path: 'plans/edit/:id', component: PlanFormComponent, canDeactivate: [panelUnsavedGuard] },
            { path: 'users', component: AdminUserListComponent },
            { path: 'billing', component: AdminBillingComponent },
            { path: 'notifications', loadChildren: () => import('./notifications/notifications-routing.module').then(m => m.NotificationsRoutingModule) },
            { path: 'landing-cms', loadChildren: () => import('./landing-cms/landing-cms-routing-module').then(m => m.LandingCmsRoutingModule) },
            { path: 'settings', component: AdminSettingsComponent },
            { path: '', redirectTo: 'dashboard', pathMatch: 'full' }
        ]
    }
];

@NgModule({
    declarations: [CompanyListComponent, CompanyFormComponent],
    imports: [PanelTableDirective,
        CommonModule,
        SharedModule,
        FormsModule,
        ReactiveFormsModule,
        RouterModule.forChild(routes),
        NgApexchartsModule,
        AdminDashboardComponent,
        PlanListComponent,
        PlanFormComponent,
        AdminSettingsComponent,
        AdminBillingComponent
    ]
})
export class AdminModule { }
