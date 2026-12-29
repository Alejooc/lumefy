import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';

import { AdminService, AdminStats, SaaSBillingPortfolioItem } from '../admin.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import { CardComponent } from '../../../theme/shared/components/card/card.component';
import { IconDirective, IconService } from '@ant-design/icons-angular';
import { ApartmentOutline, ClockCircleOutline, DollarOutline, TeamOutline, TrophyOutline } from '@ant-design/icons-angular/icons';

interface SummaryCard {
  title: string;
  value: string;
  detail: string;
  icon: string;
  tone: string;
  route: string;
  queryParams?: Record<string, string>;
  action: string;
}

interface SubscriptionEntry {
  code: string;
  count: number;
}

export interface BillingAttentionCounts {
  pending: number;
  overdue: number;
  dueSoon: number;
  noRecord: number;
}

export interface BillingAttentionItem {
  label: string;
  count: number;
  state: 'PENDING' | 'OVERDUE' | 'DUE_SOON' | 'NO_RECORD';
  description: string;
  tone: string;
}

export function countBillingAttention(portfolio: SaaSBillingPortfolioItem[]): BillingAttentionCounts {
  return portfolio.reduce<BillingAttentionCounts>((counts, company) => {
    switch (company.billing_state) {
      case 'PENDING': counts.pending += 1; break;
      case 'OVERDUE': counts.overdue += 1; break;
      case 'DUE_SOON': counts.dueSoon += 1; break;
      case 'NO_RECORD': counts.noRecord += 1; break;
    }
    return counts;
  }, { pending: 0, overdue: 0, dueSoon: 0, noRecord: 0 });
}

export function buildBillingAttentionItems(counts: BillingAttentionCounts): BillingAttentionItem[] {
  const items: BillingAttentionItem[] = [
    { label: 'Cobros por revisar', count: counts.pending, state: 'PENDING', description: 'Revisar comprobantes', tone: 'attention-pending' },
    { label: 'Suscripciones vencidas', count: counts.overdue, state: 'OVERDUE', description: 'Contactar o renovar', tone: 'attention-overdue' },
    { label: 'Vencen en 7 días', count: counts.dueSoon, state: 'DUE_SOON', description: 'Anticipar renovación', tone: 'attention-due' },
    { label: 'Sin cobro registrado', count: counts.noRecord, state: 'NO_RECORD', description: 'Verificar cartera', tone: 'attention-no-record' }
  ];
  return items.filter(item => item.count > 0);
}

@Component({
  selector: 'app-admin-dashboard',
  standalone: true,
  imports: [PanelHeaderComponent, SharedModule, CardComponent, IconDirective],
  templateUrl: './admin-dashboard.component.html',
  styleUrls: ['./admin-dashboard.component.scss']
})
export class AdminDashboardComponent implements OnInit {
  stats: AdminStats | null = null;
  billingPortfolio: SaaSBillingPortfolioItem[] = [];
  loading = true;
  loadFailed = false;
  billingLoading = true;
  billingLoadFailed = false;
  billingAttentionCounts = countBillingAttention([]);

  get billingAttentionItems(): BillingAttentionItem[] {
    return buildBillingAttentionItems(this.billingAttentionCounts);
  }
  summaryCards: SummaryCard[] = [];
  subscriptionEntries: SubscriptionEntry[] = [];

  get financialCards(): SummaryCard[] {
    return this.summaryCards.filter((card) =>
      card.title === 'Ingreso recurrente mensual estimado' || card.title === 'Cobros verificados' || card.title === 'Pagos por verificar'
    );
  }

  get usageCards(): SummaryCard[] {
    return this.summaryCards.filter((card) => !this.financialCards.includes(card));
  }

  get collectionsPeriod(): string {
    return this.stats?.collections?.period_start?.slice(0, 7) ?? '';
  }

  private adminService = inject(AdminService);
  private iconService = inject(IconService);
  private cdr = inject(ChangeDetectorRef);

  constructor() {
    this.iconService.addIcon(...[ApartmentOutline, ClockCircleOutline, DollarOutline, TeamOutline, TrophyOutline]);
  }

  ngOnInit() {
    this.loadStats();
    this.loadBillingPortfolio();
  }

  loadBillingPortfolio() {
    this.billingLoading = true;
    this.billingLoadFailed = false;
    this.adminService.getBillingPortfolio(true).subscribe({
      next: (portfolio) => {
        this.billingPortfolio = portfolio;
        this.billingAttentionCounts = countBillingAttention(portfolio);
        this.billingLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.billingLoadFailed = true;
        this.billingLoading = false;
        this.cdr.detectChanges();
      }
    });
  }

  loadStats() {
    this.loading = true;
    this.loadFailed = false;
    this.adminService.getStats(true).subscribe({
      next: (stats) => {
        this.stats = stats;
        this.subscriptionEntries = Object.entries(stats.active_subscriptions)
          .map(([code, count]) => ({ code, count }))
          .sort((a, b) => a.code.localeCompare(b.code));
        const mrrBreakdown = Object.entries(stats.mrr_by_currency || {})
          .sort(([currencyA], [currencyB]) => currencyA.localeCompare(currencyB))
          .map(([currency, amount]) => `${currency} ${amount.toLocaleString('es-CO', { minimumFractionDigits: 2 })}`)
          .join(' · ');
        const mrrValue = stats.mrr_currency
          ? `${stats.mrr_currency} ${stats.mrr.toLocaleString('es-CO', { minimumFractionDigits: 2 })}`
          : mrrBreakdown ? 'Por moneda' : 'Sin ingresos';
        const mrrDetail = !stats.mrr_currency && mrrBreakdown
          ? `${mrrBreakdown} · estimación mensual`
          : `${stats.paid_subscription_count} suscripciones de pago · estimación mensual`;
        this.summaryCards = [
          {
            title: 'Ingreso recurrente mensual estimado',
            value: mrrValue,
            detail: mrrDetail,
            icon: 'dollar',
            tone: 'text-primary bg-light-primary', route: '/admin/billing', action: 'Ver cartera'
          },
          {
            title: 'Empresas activas',
            value: stats.active_companies.toString(),
            detail: `${stats.total_companies} empresas registradas`,
            icon: 'apartment',
            tone: 'text-success bg-light-success', route: '/admin/companies', action: 'Ver empresas'
          },
          {
            title: 'Usuarios totales',
            value: stats.total_users.toString(),
            detail: 'Usuarios de todas las empresas',
            icon: 'team',
            tone: 'text-warning bg-light-warning', route: '/admin/users', action: 'Ver usuarios'
          },
          {
            title: 'Planes de pago',
            value: stats.paid_subscription_count.toString(),
            detail: `${stats.active_subscription_count} suscripciones vigentes`,
            icon: 'trophy',
            tone: 'text-danger bg-light-danger', route: '/admin/plans', action: 'Ver planes'
          }
        ];
        if (stats.collections) {
          const format = (amounts: Record<string, string>) => Object.entries(amounts)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([currency, amount]) => `${currency} ${Number(amount).toLocaleString('es-CO', { minimumFractionDigits: 2 })}`)
            .join(' · ') || 'Sin registros';
          this.summaryCards.push(
            { title: 'Cobros verificados', value: format(stats.collections.received_by_currency),
              detail: `Mes UTC desde ${stats.collections.period_start.slice(0, 10)}`, icon: 'dollar', tone: 'text-success bg-light-success',
              route: '/admin/billing', queryParams: { state: 'PAID' }, action: 'Ver cobros recibidos' },
            { title: 'Pagos por verificar', value: format(stats.collections.pending_review_by_currency),
              detail: 'Registros pendientes de revisión, todas las fechas', icon: 'clock-circle', tone: 'text-warning bg-light-warning',
              route: '/admin/billing', queryParams: { state: 'PENDING' }, action: 'Revisar pagos' }
          );
        }
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.loadFailed = true;
        this.loading = false;
        this.cdr.detectChanges();
      }
    });
  }
}
