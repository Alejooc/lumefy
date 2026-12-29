import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { PlanService, Plan } from '../plan.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import Swal from 'src/app/theme/shared/services/panel-alert';

@Component({
    selector: 'app-plan-list',
    standalone: true,
    imports: [PanelTableDirective, PanelHeaderComponent, CommonModule, RouterModule, SharedModule],
    templateUrl: './plan-list.component.html',
    styleUrls: ['./plan-list.component.scss']
})
export class PlanListComponent implements OnInit {
    plans: Plan[] = [];
    loading = false;
    loadError = '';
    hasLoaded = false;
    searchTerm = '';

    get filteredPlans(): Plan[] {
        const query = this.searchTerm.trim().toLocaleLowerCase('es');
        return query ? this.plans.filter(plan => `${plan.name} ${plan.code}`.toLocaleLowerCase('es').includes(query)) : this.plans;
    }

    private planService = inject(PlanService);
    private cdr = inject(ChangeDetectorRef);

    ngOnInit() {
        this.loadPlans();
    }

    loadPlans() {
        this.loading = true;
        this.loadError = '';
        this.planService.getAllPlans(true).subscribe({
            next: (data) => {
                this.plans = data;
                this.hasLoaded = true;
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.loading = false;
                this.loadError = 'No se pudieron cargar los planes.';
                this.cdr.detectChanges();
            }
        });
    }

    toggleStatus(plan: Plan) {
        // Implement toggle logic
        const newStatus = !plan.is_active;
        this.planService.updatePlan(plan.id, { is_active: newStatus }).subscribe({
            next: () => {
                plan.is_active = newStatus;
                this.cdr.detectChanges();
            },
            error: () => Swal.fire('Error', 'No se pudo actualizar', 'error')
        });
    }
}
