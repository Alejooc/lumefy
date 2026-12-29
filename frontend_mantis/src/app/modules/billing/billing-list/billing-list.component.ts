import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { AuthService } from 'src/app/core/services/auth.service';
import { SharedModule } from 'src/app/theme/shared/shared.module';
import { ApiService } from 'src/app/core/services/api.service';

type SubscriptionSummary = {
  plan?: string;
  valid_until?: string | null;
  subscription_status?: string;
};

type BillingRecord = {
  id: string;
  plan_code: string;
  period_start: string;
  period_end: string;
  amount: number;
  currency: string;
  status: 'PENDING' | 'PAID' | 'REJECTED' | 'CANCELLED';
  payment_method?: string | null;
  reference?: string | null;
  proof_url?: string | null;
  rejection_reason?: string | null;
};

type PlanUsageResponse = {
  plan_code: string;
  plan_name: string;
  limits: Record<string, number | null>;
  usage: Record<string, number>;
};

type PlanResourceUsage = {
  key: string;
  label: string;
  used: number;
  limit: number | null;
};

@Component({
    selector: 'app-billing-list',
    standalone: true,
    imports: [PanelTableDirective, PanelHeaderComponent, CommonModule, SharedModule, RouterModule],
    templateUrl: './billing-list.component.html',
    styleUrls: ['./billing-list.component.scss']
})
export class BillingListComponent implements OnInit {
    private api = inject(ApiService);
    readonly authService = inject(AuthService);
    subscription: SubscriptionSummary | null = null;
    records: BillingRecord[] = [];
    billingSearch = '';
    billingPage = 0;
    readonly billingPageSize = 10;
    get filteredRecords(): BillingRecord[] {
      const term = this.billingSearch.trim().toLocaleLowerCase();
      return this.records.filter(record => !term || [
        record.plan_code, record.status, record.reference, record.period_start, record.period_end
      ].join(' ').toLocaleLowerCase().includes(term));
    }
    get billingPages(): number { return Math.max(1, Math.ceil(this.filteredRecords.length / this.billingPageSize)); }
    get visibleRecords(): BillingRecord[] {
      return this.filteredRecords.slice(this.billingPage * this.billingPageSize, (this.billingPage + 1) * this.billingPageSize);
    }
    filterBilling(event: Event): void { this.billingSearch = (event.target as HTMLInputElement).value; this.billingPage = 0; }
    changeBillingPage(delta: number): void {
      this.billingPage = Math.min(this.billingPages - 1, Math.max(0, this.billingPage + delta));
    }
    resourceUsage: PlanResourceUsage[] = [];
    loading = true;
    billingLoading = true;
    usageLoading = true;
    usageError = '';
    subscriptionError = '';
    billingError = '';

    ngOnInit(): void {
      this.loadSubscription();
      this.loadPlanUsage();
    }

    loadSubscription(): void {
      this.loading = true;
      this.subscriptionError = '';
      this.api.get<SubscriptionSummary>('/companies/me').subscribe({
        next: (company) => {
          this.subscription = company;
          this.loading = false;
          this.loadBillingHistory();
        },
        error: (err) => {
          this.subscriptionError = err?.error?.detail || 'No se pudo cargar tu suscripción.';
          this.loading = false;
        }
      });
    }

    loadPlanUsage(): void {
      this.usageLoading = true;
      this.usageError = '';
      this.api.get<PlanUsageResponse>('/companies/me/plan-usage').subscribe({
        next: (response) => {
          const labels: Record<string, string> = {
            users: 'Usuarios',
            products: 'Productos',
            branches: 'Sucursales',
            storefronts: 'Tiendas online',
            apps: 'Apps instaladas'
          };
          this.resourceUsage = Object.keys(labels)
            .filter((key) => response.usage[key] !== undefined)
            .map((key) => ({
              key,
              label: labels[key],
              used: response.usage[key],
              limit: response.limits[key] ?? null
            }));
          this.usageLoading = false;
        },
        error: (err) => {
          this.usageError = err?.error?.detail || 'No se pudo cargar el consumo del plan.';
          this.usageLoading = false;
        }
      });
    }

    usagePercent(resource: PlanResourceUsage): number {
      if (resource.limit === null) return 0;
      if (resource.limit <= 0) return resource.used > 0 ? 100 : 0;
      return Math.min(Math.round((resource.used / resource.limit) * 100), 100);
    }

    usageLabel(resource: PlanResourceUsage): string {
      return resource.limit === null ? `${resource.used} · Sin límite` : `${resource.used} de ${resource.limit}`;
    }

    loadBillingHistory(): void {
      this.billingLoading = true;
      this.billingError = '';
      this.api.get<BillingRecord[]>('/companies/me/billing').subscribe({
        next: (records) => {
          this.records = records;
          this.billingPage = 0;
          this.billingLoading = false;
        },
        error: (err) => {
          this.billingError = err?.error?.detail || 'No se pudo cargar el historial de pagos.';
          this.billingLoading = false;
        }
      });
    }

    get subscriptionStatusLabel(): string {
      const status = this.subscription?.subscription_status || 'ACTIVE';
      return { ACTIVE: 'Activa', PAST_DUE: 'Pendiente de pago', SUSPENDED: 'Suspendida', CANCELED: 'Cancelada' }[status] || status;
    }

    get subscriptionStatusClass(): string {
      const status = this.subscription?.subscription_status || 'ACTIVE';
      return { ACTIVE: 'bg-success', PAST_DUE: 'bg-warning text-dark', SUSPENDED: 'bg-danger', CANCELED: 'bg-secondary' }[status] || 'bg-secondary';
    }

    billingStatusLabel(status: BillingRecord['status']): string {
      return { PENDING: 'Pendiente de validar', PAID: 'Pagado', REJECTED: 'Rechazado', CANCELLED: 'Cancelado' }[status] || status;
    }

    billingStatusClass(status: BillingRecord['status']): string {
      return { PENDING: 'bg-warning text-dark', PAID: 'bg-success', REJECTED: 'bg-danger', CANCELLED: 'bg-secondary' }[status] || 'bg-secondary';
    }
}
