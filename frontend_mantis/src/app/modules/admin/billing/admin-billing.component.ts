import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ActivatedRoute } from '@angular/router';
import Swal from 'src/app/theme/shared/services/panel-alert';

import { AdminService, SaaSBillingPortfolioItem, SaaSBillingRecord, SaaSBillingRecordPayload, SaaSBillingState } from '../admin.service';
import { Plan, PlanService } from '../plan.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { BillingPortfolioFilter, filterBillingPortfolio } from './billing-portfolio.utils';

interface BillingForm extends SaaSBillingRecordPayload {
  company_id: string;
}

@Component({
  selector: 'app-admin-billing',
  standalone: true,
  imports: [PanelTableDirective, PanelHeaderComponent, CommonModule, FormsModule, RouterModule, SharedModule, RequestFeedbackComponent],
  templateUrl: './admin-billing.component.html',
  styleUrls: ['./admin-billing.component.scss']
})
export class AdminBillingComponent implements OnInit {
  private adminService = inject(AdminService);
  private planService = inject(PlanService);
  private route = inject(ActivatedRoute);

  portfolio: SaaSBillingPortfolioItem[] = [];
  filteredPortfolio: SaaSBillingPortfolioItem[] = [];
  stateFilter: BillingPortfolioFilter = 'ALL';
  portfolioSearch = '';
  plans: Plan[] = [];
  loading = false;
  portfolioLoadFailed = false;
  plansLoadFailed = false;
  saving = false;
  showManualForm = false;
  errorMessage = '';
  formError = '';
  form: BillingForm = this.emptyForm();
  historyCompany: SaaSBillingPortfolioItem | null = null;
  historyRecords: SaaSBillingRecord[] = [];
  historyLoading = false;
  historyError = '';
  private requestedCompanyId = '';
  private historyRequestId = 0;
  private lastAttemptFingerprint = '';

  ngOnInit(): void {
    this.requestedCompanyId = this.route.snapshot.queryParamMap.get('company_id') || '';
    const requestedState = this.route.snapshot.queryParamMap.get('state') as SaaSBillingState | null;
    if (requestedState && ['PAID', 'PENDING', 'OVERDUE', 'DUE_SOON', 'NO_RECORD'].includes(requestedState)) {
      this.stateFilter = requestedState;
    }
    this.loadPlans();
  }

  loadPlans(): void {
    this.plansLoadFailed = false;
    this.planService.getAllPlans(true).subscribe({
      next: (plans) => {
        this.plans = plans.filter((plan) => plan.is_active);
        if (!this.form.plan_code && this.plans.length) {
          this.form.plan_code = this.plans[0].code;
          this.onPlanChange();
        }
        this.loadPortfolio();
      },
      error: () => {
        this.plansLoadFailed = true;
        this.loadPortfolio();
      }
    });
  }

  loadPortfolio(): void {
    this.loading = true;
    this.portfolioLoadFailed = false;
    this.errorMessage = '';
    this.adminService.getBillingPortfolio(true).subscribe({
      next: (portfolio) => {
        this.portfolio = portfolio;
        this.applyPortfolioFilter();
        if (this.requestedCompanyId) {
          const company = portfolio.find((item) => item.company_id === this.requestedCompanyId);
          if (company) {
            this.selectCompany(company);
            this.requestedCompanyId = '';
          }
        }
        this.loading = false;
        this.errorMessage = '';
      },
      error: (err) => {
        this.portfolioLoadFailed = true;
        this.showError(err);
      }
    });
  }

  applyPortfolioFilter(filter: BillingPortfolioFilter = this.stateFilter): void {
    this.stateFilter = filter;
    const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
    const query = normalize(this.portfolioSearch.trim());
    this.filteredPortfolio = filterBillingPortfolio(this.portfolio, filter).filter((company) =>
      !query || [company.company_name, company.plan, company.subscription_status]
        .some((value) => value && normalize(value).includes(query))
    );
  }

  stateFilterLabel(): string {
    return this.stateFilter === 'ALL' ? 'Todas' : this.stateLabel(this.stateFilter);
  }

  selectCompany(company: SaaSBillingPortfolioItem): void {
    this.formError = '';
    this.showManualForm = true;
    const plan = this.plans.find((item) => item.code === company.plan) || this.plans[0];
    this.form.company_id = company.company_id;
    this.form.plan_code = plan?.code || company.plan || '';
    this.form.currency = plan?.currency || 'USD';
    this.form.amount = plan?.price || 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiryDate = company.valid_until?.slice(0, 10).split('-').map(Number);
    const currentExpiry = expiryDate?.length === 3
      ? new Date(expiryDate[0], expiryDate[1] - 1, expiryDate[2])
      : today;
    const start = currentExpiry > today ? currentExpiry : today;
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + (plan?.duration_days || 30));
    this.form.period_start = this.toDateTimeInput(start);
    this.form.period_end = this.toDateTimeInput(end);
    this.loadCompanyHistory(company);
    setTimeout(() => document.getElementById('manual-billing-form')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 0);
  }

  loadCompanyHistory(company: SaaSBillingPortfolioItem): void {
    const requestId = ++this.historyRequestId;
    this.historyCompany = company;
    this.historyLoading = true;
    this.historyError = '';
    this.historyRecords = [];
    this.adminService.getCompanyBillingRecords(company.company_id, true).subscribe({
      next: (records) => {
        if (requestId !== this.historyRequestId) return;
        this.historyRecords = records;
        this.historyLoading = false;
      },
      error: () => {
        if (requestId !== this.historyRequestId) return;
        this.historyRecords = [];
        this.historyLoading = false;
        this.historyError = 'No se pudo consultar el historial de cobros.';
      }
    });
  }

  onPlanChange(): void {
    const plan = this.plans.find((item) => item.code === this.form.plan_code);
    if (!plan) {
      return;
    }
    this.form.currency = plan.currency || 'USD';
    this.form.amount = plan.price || 0;
    const start = this.form.period_start ? new Date(this.form.period_start) : new Date();
    const end = new Date(start);
    end.setDate(end.getDate() + (plan.duration_days || 30));
    this.form.period_end = this.toDateTimeInput(end);
  }

  saveRecord(): void {
    if (this.saving) return;
    this.formError = '';
    if (!this.form.company_id || !this.form.plan_code || !this.form.period_start || !this.form.period_end) {
      this.formError = 'Completa empresa, plan, periodo e importe.';
      return;
    }
    if (!Number.isFinite(this.form.amount) || this.form.amount <= 0) {
      this.formError = 'El importe debe ser mayor que cero.';
      return;
    }
    const start = new Date(this.form.period_start);
    const end = new Date(this.form.period_end);
    if (!Number.isFinite(start.getTime()) || !Number.isFinite(end.getTime()) || end <= start) {
      this.formError = 'El fin del periodo debe ser posterior al inicio.';
      return;
    }
    this.saving = true;
    this.errorMessage = '';
    const payload: SaaSBillingRecordPayload = {
      idempotency_key: this.form.idempotency_key,
      plan_code: this.form.plan_code,
      period_start: start.toISOString(),
      period_end: end.toISOString(),
      amount: Number(this.form.amount),
      currency: this.form.currency?.trim().toUpperCase(),
      payment_method: this.form.payment_method?.trim() || 'MANUAL_TRANSFER',
      reference: this.form.reference?.trim() || null,
      proof_url: this.form.proof_url?.trim() || null,
      notes: this.form.notes?.trim() || null
    };
    const fingerprint = JSON.stringify({ company_id: this.form.company_id, ...payload, idempotency_key: undefined });
    if (this.lastAttemptFingerprint && this.lastAttemptFingerprint !== fingerprint) {
      payload.idempotency_key = globalThis.crypto.randomUUID();
      this.form.idempotency_key = payload.idempotency_key;
    }
    this.lastAttemptFingerprint = fingerprint;
    this.adminService.createBillingRecord(this.form.company_id, payload, true).subscribe({
      next: () => {
        this.saving = false;
        this.form = this.emptyForm();
        this.lastAttemptFingerprint = '';
        this.showManualForm = false;
        this.portfolioSearch = '';
        this.stateFilter = 'PENDING';
        this.loadPortfolio();
        Swal.fire('Registrado', 'El cobro quedó pendiente de verificación.', 'success');
      },
      error: (err) => {
        this.saving = false;
        this.formError = err?.error?.detail || 'No se pudo registrar el cobro. Puedes reintentar.';
      }
    });
  }

  approve(record: SaaSBillingRecord): void {
    Swal.fire({
      title: '¿Aprobar cobro?',
      text: 'La aprobación renovará la suscripción de la empresa con este periodo.',
      input: 'text',
      inputLabel: 'Referencia del pago',
      inputValue: record.reference || '',
      inputPlaceholder: 'TRX-12345 o comprobante',
      inputValidator: (value) => (record.proof_url || value?.trim().length >= 3)
        ? undefined
        : 'Indica una referencia de al menos 3 caracteres o conserva un comprobante.',
      showCancelButton: true,
      confirmButtonText: 'Aprobar y renovar'
    }).then((result) => {
      if (!result.isConfirmed) {
        return;
      }
      this.saving = true;
      this.adminService.verifyBillingRecord(record.id, {
        status: 'PAID',
        reference: result.value?.trim() || record.reference || null
      }, true).subscribe({
        next: () => {
          this.saving = false;
          this.loadPortfolio();
          if (this.historyCompany?.company_id === record.company_id) this.loadCompanyHistory(this.historyCompany);
        },
        error: (err) => {
          this.saving = false;
          this.showError(err);
        }
      });
    });
  }

  reject(record: SaaSBillingRecord): void {
    Swal.fire({
      title: 'Rechazar comprobante',
      input: 'textarea',
      inputLabel: 'Motivo',
      inputPlaceholder: 'Explica qué debe corregirse',
      inputValidator: (value) => value?.trim().length >= 3 ? undefined : 'Indica un motivo.',
      showCancelButton: true,
      confirmButtonText: 'Rechazar',
      confirmButtonColor: '#dc3545'
    }).then((result) => {
      if (!result.isConfirmed) {
        return;
      }
      this.saving = true;
      this.adminService.verifyBillingRecord(record.id, {
        status: 'REJECTED',
        rejection_reason: result.value.trim()
      }, true).subscribe({
        next: () => {
          this.saving = false;
          this.loadPortfolio();
          if (this.historyCompany?.company_id === record.company_id) this.loadCompanyHistory(this.historyCompany);
        },
        error: (err) => {
          this.saving = false;
          this.showError(err);
        }
      });
    });
  }

  stateLabel(state: SaaSBillingPortfolioItem['billing_state']): string {
    return {
      PAID: 'Pagado',
      PENDING: 'Pendiente',
      OVERDUE: 'Vencido',
      DUE_SOON: 'Por vencer',
      NO_RECORD: 'Sin registro'
    }[state];
  }

  stateClass(state: SaaSBillingPortfolioItem['billing_state']): string {
    return {
      PAID: 'text-bg-success',
      PENDING: 'text-bg-warning',
      OVERDUE: 'text-bg-danger',
      DUE_SOON: 'text-bg-info',
      NO_RECORD: 'text-bg-secondary'
    }[state];
  }

  recordStatusLabel(status: string): string {
    return ({ PENDING: 'Pendiente', PAID: 'Pagado', REJECTED: 'Rechazado', OVERDUE: 'Vencido' } as Record<string, string>)[status] || status;
  }

  subscriptionStatusLabel(status: string | null | undefined): string {
    const normalized = (status || 'ACTIVE').toUpperCase();
    return ({ ACTIVE: 'Activa', PAST_DUE: 'Vencida', SUSPENDED: 'Suspendida', CANCELED: 'Cancelada', CANCELLED: 'Cancelada' } as Record<string, string>)[normalized] || status || 'Activa';
  }

  private emptyForm(): BillingForm {
    return {
      idempotency_key: globalThis.crypto.randomUUID(),
      company_id: '',
      plan_code: this.plans[0]?.code || '',
      period_start: this.toDateTimeInput(new Date()),
      period_end: this.toDateTimeInput(new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)),
      amount: this.plans[0]?.price || 0,
      currency: this.plans[0]?.currency || 'USD',
      payment_method: 'MANUAL_TRANSFER',
      reference: '',
      proof_url: '',
      notes: ''
    };
  }

  private toDateTimeInput(date: Date): string {
    const pad = (value: number) => value.toString().padStart(2, '0');
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
  }

  private showError(err: { error?: { detail?: string } }): void {
    this.loading = false;
    this.saving = false;
    this.errorMessage = err?.error?.detail || 'No se pudo completar la operación de cobro.';
  }
}
