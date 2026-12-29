import { panelUnsavedGuard } from '../../theme/shared/components/panel-unsaved.guard';
import { NgModule } from '@angular/core';
import { RouterModule, Routes } from '@angular/router';
import { BranchListComponent } from './branch-list/branch-list.component';
import { BranchFormComponent } from './branch-form/branch-form.component';

const routes: Routes = [
    { path: '', component: BranchListComponent },
    { path: 'create', component: BranchFormComponent, canDeactivate: [panelUnsavedGuard] },
    { path: 'edit/:id', component: BranchFormComponent, canDeactivate: [panelUnsavedGuard] }
];

@NgModule({
    imports: [RouterModule.forChild(routes)],
    exports: [RouterModule]
})
export class BranchesRoutingModule { }
