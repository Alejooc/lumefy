import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ApiService } from 'src/app/core/services/api.service';
import { AppMarketplaceService } from 'src/app/core/services/app-marketplace.service';
import { Branch } from 'src/app/core/services/branch.service';
import {
  ChartData,
  DashboardCard,
  DashboardAlert,
  DashboardService,
  RecentOrder,
  TransactionHistory
} from 'src/app/core/services/dashboard.service';
import { MonthlyBarChartComponent } from 'src/app/theme/shared/apexchart/monthly-bar-chart/monthly-bar-chart.component';
import { IncomeOverviewChartComponent } from 'src/app/theme/shared/apexchart/income-overview-chart/income-overview-chart.component';
import { CardComponent } from 'src/app/theme/shared/components/card/card.component';
import { PanelHeaderComponent } from 'src/app/theme/shared/components/panel-header.component';
import { PermissionService } from 'src/app/core/services/permission.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { IconDirective, IconService } from '@ant-design/icons-angular';
import { FallOutline, GiftOutline, MessageOutline, RiseOutline, SettingOutline } from '@ant-design/icons-angular/icons';

type DashboardFilters = { date_from?: string; date_to?: string; branch_id?: string };
type OnboardingStep = { id: string; done: boolean; title?: string; route?: string };

@Component({
  selector: 'app-default',
  imports: [PanelActionDirective, PanelTableDirective,
    PanelHeaderComponent,
    CommonModule,
    RouterModule,
    CardComponent,
    IconDirective,
    MonthlyBarChartComponent,
    IncomeOverviewChartComponent,
    FormsModule
  ],
  templateUrl: './default.component.html',
  styleUrls: ['./default.component.scss']
})
export class DefaultComponent implements OnInit {
  private iconService = inject(IconService);
  private dashboardService = inject(DashboardService);
  private apiService = inject(ApiService);
  private cdr = inject(ChangeDetectorRef);
  private permissions = inject(PermissionService);
  private authService = inject(AuthService);
  company$ = this.authService.currentCompany;
  private apps = inject(AppMarketplaceService);
  private storeEnabled = false;
  onboarding: OnboardingStep[] = [];
  onboardingError = false;
  onboardingLoading = false;
  showCompletedSetup = false;
  private readonly onboardingLinks: Record<string, { title: string; route: string }> = {
    branch: { title: 'Crear sucursal', route: '/branches' },
    warehouse: { title: 'Crear bodega', route: '/inventory/warehouses' },
    product: { title: 'Crear producto', route: '/products/create' },
    price: { title: 'Definir precio', route: '/products' },
    publication: { title: 'Publicar producto', route: '/apps/ecommerce/store' },
    domain: { title: 'Verificar dominio propio (opcional)', route: '/apps/ecommerce/store' },
    payments: { title: 'Configurar pagos de producción', route: '/apps/ecommerce/store' },
    first_sale: { title: 'Completar primera venta', route: '/sales' }
  };

  get onboardingSteps() {
    return this.onboarding.filter(step => this.onboardingLinks[step.id] &&
      (this.storeEnabled || !['publication', 'domain', 'payments'].includes(step.id)))
      .map(step => ({ ...step, ...this.onboardingLinks[step.id] }));
  }

  get coreOnboardingSteps() {
    return this.onboardingSteps.filter(step => ['branch', 'warehouse', 'product', 'price', 'first_sale'].includes(step.id));
  }

  get pendingOnboardingSteps() { return this.onboardingSteps.filter((step) => !step.done); }
  get completedOnboardingSteps() { return this.onboardingSteps.filter((step) => step.done); }

  get priorityStep() {
    return this.coreOnboardingSteps.find(step => !step.done) ?? null;
  }

  get priorityRoute(): string | null {
    if (this.onboardingError) return null;
    if (this.priorityStep) return this.priorityStep.route ?? null;
    if (this.permissions.hasPermission('pos_access')) return '/pos';
    if (this.canViewSales || this.permissions.hasPermission('create_sales')) return '/sales';
    if (this.permissions.hasAnyPermission(['view_inventory', 'manage_inventory'])) return '/inventory';
    if (this.permissions.hasPermission('view_products')) return '/products';
    if (this.canViewReports) return '/reports';
    if (this.permissions.hasAnyPermission(['view_storefront', 'manage_storefront']) && this.storeEnabled) return '/apps/ecommerce';
    if (this.canManageCompany) return '/company/profile';
    return null;
  }

  get priorityPendingQueryParams(): { pending: string; branch_id: string | null } {
    return { pending: '1', branch_id: this.selectedBranchId || null };
  }

  get priorityTitle(): string {
    if (this.onboardingError) return 'No se pudo cargar tu avance';
    return this.priorityStep ? 'Prepara tu comercio' : 'Tu operación de hoy';
  }

  get priorityAction(): string {
    if (this.priorityStep) return this.priorityStep.title ?? 'Continuar configuración';
    switch (this.priorityRoute) {
      case '/pos': return 'Abrir punto de venta';
      case '/sales': return this.permissions.hasAnyPermission(['manage_sales', 'create_sales']) ? 'Abrir ventas' : 'Ver ventas';
      case '/inventory': return 'Revisar inventario';
      case '/products': return 'Ver productos';
      case '/reports': return 'Abrir informes';
      case '/apps/ecommerce': return 'Abrir tienda';
      case '/company/profile': return 'Ver mi empresa';
      default: return 'Abrir panel';
    }
  }

  get priorityDescription(): string {
    if (this.onboardingError) return 'Vuelve a consultar la configuración para retomar el paso pendiente.';
    if (this.onboardingLoading && !this.onboarding.length) return 'Cargando el avance de configuración de tu comercio.';
    if (this.priorityStep) return 'Completa la configuración para empezar a vender.';
    if (this.actionableRecentOrders.length) return 'Hay pedidos recientes que necesitan seguimiento.';
    switch (this.priorityRoute) {
      case '/pos': return 'La caja está lista para tu siguiente venta.';
      case '/sales': return 'Consulta los pedidos disponibles para tu perfil.';
      case '/inventory': return 'Revisa existencias y movimientos autorizados.';
      case '/products': return 'Consulta el catálogo de tu empresa.';
      case '/reports': return 'Revisa los resultados de tu negocio.';
      case '/apps/ecommerce': return 'Consulta el estado de tu tienda online.';
      case '/company/profile': return 'Revisa los datos de tu empresa.';
      default: return 'Consulta la información disponible para tu perfil.';
    }
  }

  get actionableRecentOrders(): RecentOrder[] {
    if (!this.canViewSales) return [];
    return this.recentOrder.filter(order => order.status_type !== 'text-success');
  }

  loadOnboarding(): void {
    this.onboardingError = false;
    this.onboardingLoading = true;
    this.apiService.get<OnboardingStep[]>('/dashboard/onboarding').subscribe({
      next: steps => { this.onboarding = steps; this.onboardingLoading = false; this.cdr.markForCheck(); },
      error: () => { this.onboardingError = true; this.onboardingLoading = false; this.cdr.markForCheck(); }
    });
  }

  private readonly setupOptions = [
    { title: 'Gestionar sucursales', description: 'Revisa desde dónde vendes y despachas.', route: '/branches', permissions: ['manage_settings'] },
    { title: 'Agregar producto', description: 'Registra un producto en tu catálogo.', route: '/products/create', permissions: ['view_products', 'manage_inventory'] },
    { title: 'Crear cotización', description: 'Prepara una propuesta para tu cliente.', route: '/sales/quote', permissions: ['view_sales', 'create_sales'] },
    { title: 'Configurar tienda online', description: 'Revisa los datos de tu tienda.', route: '/apps/ecommerce/store', permissions: ['view_storefront', 'manage_storefront'], requiresStore: true }
  ];

  AnalyticEcommerce: DashboardCard[] = [];
  recentOrder: RecentOrder[] = [];
  transaction: TransactionHistory[] = [];
  alerts: DashboardAlert[] = [];
  monthlySalesData: ChartData | null = null;
  incomeOverviewData: ChartData | null = null;
  isLoading = true;
  refreshing = false;
  private hasLoaded = false;
  errorMessage = '';
  filterError = '';
  private dashboardRequest = 0;
  dateFrom = '';
  dateTo = '';
  period: 'today' | 'week' | 'custom' = 'today';
  selectedBranchId = '';
  branches: Branch[] = [];

  get startupSteps() {
    return this.setupOptions.filter((step) =>
      (!step.requiresStore || this.storeEnabled) && step.permissions.every((key) => this.permissions.hasPermission(key))
    );
  }

  get canManageCompany(): boolean {
    return this.permissions.hasPermission('manage_company');
  }

  get canManageSettings(): boolean {
    return this.permissions.hasPermission('manage_settings');
  }

  get canViewSales(): boolean {
    return this.permissions.hasAnyPermission(['view_sales', 'manage_sales']);
  }

  get canViewReports(): boolean {
    return this.permissions.hasPermission('view_reports');
  }

  constructor() {
    this.iconService.addIcon(...[RiseOutline, FallOutline, SettingOutline, GiftOutline, MessageOutline]);
  }

  ngOnInit(): void {
    this.setPeriod('today', false);
    if (this.permissions.hasAnyPermission(['manage_settings', 'manage_inventory', 'manage_sales', 'manage_storefront'])) {
      this.loadOnboarding();
    }
    if (this.permissions.hasPermission('manage_storefront') && this.permissions.hasPermission('view_storefront')) {
      this.apps.getAvailability().subscribe({
        next: (apps) => {
          this.storeEnabled = apps.some((app) => app.slug === 'ecommerce' && app.is_enabled);
          this.cdr.markForCheck();
        },
        error: () => { this.storeEnabled = false; }
      });
    }
    if (this.canManageSettings) this.loadBranches();
    this.loadDashboard();
  }

  loadBranches(): void {
    this.apiService.get<Branch[]>('/branches').subscribe({
      next: (data) => {
        this.branches = data;
        this.cdr.detectChanges();
      },
      error: () => undefined
    });
  }

  loadDashboard(): void {
    const request = ++this.dashboardRequest;
    this.isLoading = !this.hasLoaded;
    this.refreshing = this.hasLoaded;
    this.errorMessage = '';
    const filters: DashboardFilters = {};
    if (this.dateFrom) filters.date_from = this.dateFrom;
    if (this.dateTo) filters.date_to = this.dateTo;
    if (this.selectedBranchId) filters.branch_id = this.selectedBranchId;

    this.dashboardService.getStats(filters).subscribe({
      next: (stats) => {
        if (request !== this.dashboardRequest) return;
        this.hasLoaded = true;
        this.refreshing = false;
        this.AnalyticEcommerce = stats.cards;
        this.recentOrder = stats.recent_orders;
        this.transaction = stats.transactions;
        this.alerts = stats.alerts || [];
        this.monthlySalesData = stats.monthly_sales;
        this.incomeOverviewData = stats.income_overview;
        this.isLoading = false;
        this.cdr.detectChanges();
      },
      error: (error) => {
        if (request !== this.dashboardRequest) return;
        this.refreshing = false;
        console.error('Error fetching dashboard stats', error);
        this.errorMessage = 'No pudimos cargar los datos de tu negocio.';
        this.isLoading = false;
        this.cdr.detectChanges();
      }
    });
  }

  applyFilters(): void {
    this.filterError = '';
    if (!this.dateFrom || !this.dateTo || this.dateFrom > this.dateTo) {
      this.filterError = 'Selecciona un intervalo válido. La fecha inicial debe ser anterior o igual a la final.';
      return;
    }
    this.loadDashboard();
  }

  setPeriod(period: 'today' | 'week' | 'custom', reload = true): void {
    this.filterError = '';
    this.period = period;
    if (period === 'custom') return;
    const timezone = this.authService.currentCompanyValue?.timezone || 'America/Bogota';
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(item => item.type === type)?.value;
    const todayParts = `${part('year')}-${part('month')}-${part('day')}`;
    const today = new Date(`${todayParts}T12:00:00Z`);
    const start = new Date(today);
    if (period === 'week') start.setUTCDate(today.getUTCDate() - ((today.getUTCDay() + 6) % 7));
    const localDay = (date: Date) => `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
    this.dateFrom = localDay(start);
    this.dateTo = localDay(today);
    if (reload) this.loadDashboard();
  }

  clearFilters(): void {
    this.setPeriod('today', false);
    this.selectedBranchId = '';
    this.loadDashboard();
  }
}
