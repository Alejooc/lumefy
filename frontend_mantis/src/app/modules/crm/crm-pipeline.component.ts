import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { forkJoin, Subscription } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';

import { Opportunity, OpportunityService, OpportunityStage } from '../../core/services/opportunity.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { CardComponent } from '../../theme/shared/components/card/card.component';

@Component({
  selector: 'app-crm-pipeline',
  standalone: true,
  imports: [PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule, CardComponent],
  templateUrl: './crm-pipeline.component.html'
})
export class CrmPipelineComponent implements OnInit, OnDestroy {
  private opportunitiesService = inject(OpportunityService);
  private swal = inject(SweetAlertService);
  private auth = inject(AuthService);
  private loadRequest?: Subscription;
  get currencyCode(): string {
    return this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';
  }

  loading = false;
  loadError = '';
  hasLoaded = false;
  creating = false;
  opportunities: Opportunity[] = [];
  search = '';
  private appliedSearch = '';
  readonly pageSize = 25;
  pages: Record<OpportunityStage, number> = { NEW: 0, QUALIFIED: 0, PROPOSAL: 0, WON: 0, LOST: 0 };
  hasNext: Partial<Record<OpportunityStage, boolean>> = {};
  mobileStage: OpportunityStage = 'NEW';
  lead = this.emptyLead();
  readonly stages: Array<{ key: OpportunityStage; label: string }> = [
    { key: 'NEW', label: 'Nuevo' },
    { key: 'QUALIFIED', label: 'Calificado' },
    { key: 'PROPOSAL', label: 'Propuesta' },
    { key: 'WON', label: 'Ganado' },
    { key: 'LOST', label: 'Perdido' }
  ];

  ngOnInit(): void { this.load(); }
  ngOnDestroy(): void { this.loadRequest?.unsubscribe(); }

  load(): void {
    this.loadRequest?.unsubscribe();
    this.loading = true;
    this.loadError = '';
    this.loadRequest = forkJoin(this.stages.map(stage =>
      this.opportunitiesService.list(stage.key, this.appliedSearch, this.pages[stage.key] * this.pageSize, this.pageSize + 1)
    )).subscribe({
      next: (groups) => {
        this.opportunities = groups.flatMap((items, index) => {
          this.hasNext[this.stages[index].key] = items.length > this.pageSize;
          return items.slice(0, this.pageSize);
        });
        this.hasLoaded = true; this.loading = false;
      },
      error: () => { this.loading = false; this.loadError = 'No se pudo cargar el pipeline comercial.'; }
    });
  }
  searchOpportunities(): void {
    this.appliedSearch = this.search.trim();
    for (const stage of this.stages) this.pages[stage.key] = 0;
    this.load();
  }
  changePage(stage: OpportunityStage, delta: number): void {
    if (this.loading || this.pages[stage] + delta < 0 || (delta > 0 && !this.hasNext[stage])) return;
    this.pages[stage] += delta; this.load();
  }

  create(): void {
    if (!this.lead.name.trim()) return;
    this.creating = true;
    this.opportunitiesService.create({ ...this.lead, name: this.lead.name.trim() }).subscribe({
      next: () => {
        this.lead = this.emptyLead();
        this.creating = false;
        this.searchOpportunities();
      },
      error: (error) => { this.creating = false; this.swal.error('Error', error?.error?.detail || 'No se pudo crear la oportunidad.'); }
    });
  }

  move(opportunity: Opportunity, stage: OpportunityStage): void {
    if (opportunity.stage === stage) return;
    const payload: Partial<Opportunity> = { stage };
    if (stage === 'LOST') {
      const reason = window.prompt('Motivo de pérdida');
      if (!reason?.trim()) return;
      payload.lost_reason = reason.trim();
    }
    this.opportunitiesService.update(opportunity.id, payload).subscribe({
      next: () => { this.pages[stage] = 0; this.load(); },
      error: (error) => this.swal.error('Error', error?.error?.detail || 'No se pudo actualizar la oportunidad.')
    });
  }

  items(stage: OpportunityStage): Opportunity[] { return this.opportunities.filter((item) => item.stage === stage); }
  weightedTotal(stage: OpportunityStage): number { return this.items(stage).reduce((total, item) => total + item.expected_revenue * item.probability / 100, 0); }

  private emptyLead(): Partial<Opportunity> {
    return { name: '', stage: 'NEW', expected_revenue: 0, probability: 10, contact_name: '', contact_email: '', contact_phone: '', notes: '' };
  }
}
