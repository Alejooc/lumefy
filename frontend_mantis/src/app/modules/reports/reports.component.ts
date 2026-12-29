import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import {
    ApexAxisChartSeries,
    ApexChart,
    ApexDataLabels,
    ApexFill,
    ApexLegend,
    ApexNonAxisChartSeries,
    ApexPlotOptions,
    ApexResponsive,
    ApexStroke,
    ApexTooltip,
    ApexXAxis,
    ApexYAxis
} from 'ng-apexcharts';
import { Branch } from '../../core/services/branch.service';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';

type ReportChartOptions = {
    series: ApexNonAxisChartSeries | ApexAxisChartSeries;
    chart: ApexChart;
    responsive?: ApexResponsive[];
    labels?: string[];
    plotOptions?: ApexPlotOptions;
    xaxis?: ApexXAxis;
    yaxis?: ApexYAxis;
    tooltip?: ApexTooltip;
    fill?: ApexFill;
    stroke?: ApexStroke;
    colors?: string[];
    dataLabels?: ApexDataLabels;
    legend?: ApexLegend;
};

interface SalesSummaryRow {
    date: string;
    total: number;
}

interface TopProductRow {
    name: string;
    quantity: number;
    revenue: number;
}

interface InventoryValueSummary {
    total_items: number;
    total_value: number;
    low_stock_items: number;
}

interface FinancialSummary {
    revenue: number;
    cost: number;
    profit: number;
    margin: number;
}

interface InventoryTurnoverRow {
    product_name: string;
    stock: number;
    sold_quantity: number;
    turnover_rate: number;
}

interface SalesByCategoryRow {
    category_name: string;
    revenue: number;
}

interface DailyCloseSummary {
    date: string;
    branch_id?: string | null;
    sales_count: number;
    gross_sales: number;
    payments_cash: number;
    payments_card: number;
    payments_credit: number;
    returns_count: number;
    total_refunds: number;
    net_sales: number;
    sessions_opened_count: number;
    sessions_closed_count: number;
    opening_amount_total: number;
    expected_amount_total: number;
    counted_amount_total: number;
    over_short_total: number;
    open_sessions_now: number;
}

interface PosOpsTopCashier {
    user_id: string;
    user_name: string;
    sessions_closed: number;
    sales_total: number;
    cash_total: number;
    card_total: number;
    credit_total: number;
}

interface PosOperationsSummary {
    date: string;
    branch_id?: string | null;
    sessions_opened: number;
    sessions_closed: number;
    sessions_reopened: number;
    sessions_open_now: number;
    expected_total: number;
    counted_total: number;
    over_short_total: number;
    alert_threshold: number;
    alert_sessions_count: number;
    payments_cash: number;
    payments_card: number;
    payments_credit: number;
    top_cashiers: PosOpsTopCashier[];
}

interface BranchListResponse {
    items?: Branch[];
}

@Component({
    selector: 'app-reports',
    templateUrl: './reports.component.html',
    styleUrls: ['./reports.component.scss'],
    standalone: false
})
export class ReportsComponent implements OnInit {
    private api = inject(ApiService);
    private auth = inject(AuthService);
    private cdr = inject(ChangeDetectorRef);

    filterDays = '30';
    filterStartDate = '';
    filterEndDate = '';
    filterBranchId = '';

    branches: Branch[] = [];
    branchesLoadError = false;
    activeTab = 'general';

    salesChartOptions: Partial<ReportChartOptions>;
    topProductsChartOptions: Partial<ReportChartOptions>;
    categoryChartOptions: Partial<ReportChartOptions>;

    salesSummary: SalesSummaryRow[] = [];
    topProducts: TopProductRow[] = [];
    inventoryValue: InventoryValueSummary = { total_items: 0, total_value: 0, low_stock_items: 0 };
    financialSummary: FinancialSummary = { revenue: 0, cost: 0, profit: 0, margin: 0 };
    inventoryTurnover: InventoryTurnoverRow[] = [];
    salesByCategory: SalesByCategoryRow[] = [];
    dailyClose: DailyCloseSummary = {
        date: '',
        branch_id: null,
        sales_count: 0,
        gross_sales: 0,
        payments_cash: 0,
        payments_card: 0,
        payments_credit: 0,
        returns_count: 0,
        total_refunds: 0,
        net_sales: 0,
        sessions_opened_count: 0,
        sessions_closed_count: 0,
        opening_amount_total: 0,
        expected_amount_total: 0,
        counted_amount_total: 0,
        over_short_total: 0,
        open_sessions_now: 0
    };
    posOperations: PosOperationsSummary = {
        date: '',
        branch_id: null,
        sessions_opened: 0,
        sessions_closed: 0,
        sessions_reopened: 0,
        sessions_open_now: 0,
        expected_total: 0,
        counted_total: 0,
        over_short_total: 0,
        alert_threshold: 20,
        alert_sessions_count: 0,
        payments_cash: 0,
        payments_card: 0,
        payments_credit: 0,
        top_cashiers: []
    };

    isLoading = false;
    reportLoadErrors: string[] = [];
    filterError = '';
    private loadGeneration = 0;
    currencySymbol = '$';
    companyTimezone = 'America/Bogota';

    constructor() {
        this.salesChartOptions = {};
        this.topProductsChartOptions = {};
        this.categoryChartOptions = {};
        this.initCharts();
    }

    get filterSummary(): string {
        const periods: Record<string, string> = {
            '7': 'Últimos 7 días', '30': 'Últimos 30 días', '90': 'Últimos 3 meses',
            '365': 'Último año', custom: `Personalizado: ${this.filterStartDate || 'inicio'} – ${this.filterEndDate || 'hoy'}`
        };
        const branch = this.branches.find(item => item.id === this.filterBranchId)?.name || 'Todas las sucursales';
        return `${periods[this.filterDays] || periods['30']} · ${branch}`;
    }

    ngOnInit(): void {
        this.auth.currentCompany.subscribe((company) => {
            const nextTimezone = company?.timezone || 'America/Bogota';
            const timezoneChanged = nextTimezone !== this.companyTimezone;
            this.companyTimezone = nextTimezone;
            if (company?.currency_symbol) {
                this.currencySymbol = company.currency_symbol;
            }
            this.cdr.detectChanges();
            if (timezoneChanged) this.loadData();
        });

        this.loadBranches();
        this.loadData();
    }

    initCharts() {
        this.salesChartOptions = {
            series: [{ name: 'Ingresos', data: [] }],
            chart: { type: 'area', height: 350 },
            dataLabels: { enabled: false },
            stroke: { curve: 'smooth', width: 2 },
            xaxis: { categories: [] },
            yaxis: { title: { text: 'Ingresos' } },
            fill: { type: 'gradient', gradient: { shadeIntensity: 1, opacityFrom: 0.7, opacityTo: 0.9, stops: [0, 90, 100] } },
            tooltip: { y: { formatter: (value: number) => `${this.currencySymbol} ${Number(value).toFixed(2)}` } },
            colors: ['#0d6efd']
        };

        this.topProductsChartOptions = {
            series: [],
            chart: { type: 'donut', height: 350 },
            labels: [],
            responsive: [{ breakpoint: 480, options: { chart: { width: 200 }, legend: { position: 'bottom' } } }]
        };

        this.categoryChartOptions = {
            series: [],
            chart: { type: 'pie', height: 350 },
            labels: [],
            responsive: [{ breakpoint: 480, options: { chart: { width: 200 }, legend: { position: 'bottom' } } }]
        };
    }

    loadBranches() {
        this.branchesLoadError = false;
        this.api.get<BranchListResponse | Branch[]>('/branches?limit=100').subscribe({
            next: (data) => {
                this.branchesLoadError = false;
                if (Array.isArray(data)) {
                    this.branches = data;
                } else {
                    this.branches = data.items || [];
                }
            },
            error: () => {
                this.branchesLoadError = true;
                this.cdr.detectChanges();
            }
        });
    }

    applyFilters() {
        this.loadData();
    }

    clearDateFilters() {
        this.filterStartDate = '';
        this.filterEndDate = '';
        if (this.filterDays === 'custom') {
            this.filterDays = '30';
        }
        this.loadData();
    }

    getQueryParams(): string {
        let params = `?days=${this.filterDays !== 'custom' ? this.filterDays : 30}`;
        if (this.filterDays === 'custom') {
            if (this.filterStartDate) params += `&start_date=${this.filterStartDate}T00:00:00`;
            if (this.filterEndDate) params += `&end_date=${this.filterEndDate}T23:59:59.999999`;
        }
        if (this.filterBranchId) {
            params += `&branch_id=${this.filterBranchId}`;
        }
        return params;
    }

    getDailyCloseParams(): string {
        const today = this.getCompanyToday();
        const target = this.filterDays === 'custom' && this.filterEndDate ? this.filterEndDate : today;
        let params = `?target_date=${target}`;
        if (this.filterBranchId) {
            params += `&branch_id=${this.filterBranchId}`;
        }
        return params;
    }

    getPosOperationsParams(): string {
        const today = this.getCompanyToday();
        const target = this.filterDays === 'custom' && this.filterEndDate ? this.filterEndDate : today;
        let params = `?target_date=${target}`;
        if (this.filterBranchId) {
            params += `&branch_id=${this.filterBranchId}`;
        }
        return params;
    }

    private getCompanyToday(): string {
        const date = (timeZone: string) => {
            const parts = new Intl.DateTimeFormat('en-CA', { timeZone, year:'numeric', month:'2-digit', day:'2-digit' }).formatToParts(new Date());
            const part = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value;
            return `${part('year')}-${part('month')}-${part('day')}`;
        };
        try { return date(this.companyTimezone); } catch { return date('America/Bogota'); }
    }

    loadData() {
        if (this.filterDays === 'custom' && (!this.filterStartDate || !this.filterEndDate || this.filterStartDate > this.filterEndDate)) {
            this.filterError = 'Selecciona un intervalo válido con fecha inicial y final.';
            return;
        }
        this.filterError = '';
        const generation = ++this.loadGeneration;
        this.reportLoadErrors = [];
        this.isLoading = true;
        this.salesSummary = [];
        this.topProducts = [];
        this.inventoryValue = { total_items: 0, total_value: 0, low_stock_items: 0 };
        this.financialSummary = { revenue: 0, cost: 0, profit: 0, margin: 0 };
        this.inventoryTurnover = [];
        this.salesByCategory = [];
        this.dailyClose = { ...this.dailyClose, date: '', sales_count: 0, gross_sales: 0, payments_cash: 0, payments_card: 0, payments_credit: 0, returns_count: 0, total_refunds: 0, net_sales: 0, sessions_opened_count: 0, sessions_closed_count: 0, opening_amount_total: 0, expected_amount_total: 0, counted_amount_total: 0, over_short_total: 0, open_sessions_now: 0 };
        this.posOperations = { ...this.posOperations, date: '', sessions_opened: 0, sessions_closed: 0, sessions_reopened: 0, sessions_open_now: 0, expected_total: 0, counted_total: 0, over_short_total: 0, alert_sessions_count: 0, payments_cash: 0, payments_card: 0, payments_credit: 0, top_cashiers: [] };
        this.salesChartOptions = { ...this.salesChartOptions, series: [{ name: 'Ingresos', data: [] }], xaxis: { categories: [] } };
        this.topProductsChartOptions = { ...this.topProductsChartOptions, series: [], labels: [] };
        this.categoryChartOptions = { ...this.categoryChartOptions, series: [], labels: [] };
        this.cdr.detectChanges();

        const params = this.getQueryParams();
        let requestsCompleted = 0;
        const totalRequests = 8;

        const checkCompleted = (failedReport?: string) => {
            if (generation !== this.loadGeneration) return;
            if (failedReport) this.reportLoadErrors = [...this.reportLoadErrors, failedReport];
            requestsCompleted += 1;
            if (requestsCompleted >= totalRequests) {
                this.isLoading = false;
                this.cdr.detectChanges();
            }
        };

        this.api.get<SalesSummaryRow[]>(`/reports/sales-summary${params}`).subscribe({
            next: (data) => {
                if (generation !== this.loadGeneration) return;
                this.salesSummary = data;
                this.salesChartOptions = {
                    ...this.salesChartOptions,
                    series: [{ name: 'Ingresos', data: data.map((row) => row.total) }],
                    xaxis: { categories: data.map((row) => row.date) }
                };
                checkCompleted();
            },
            error: () => checkCompleted('Evolución de ingresos')
        });

        this.api.get<TopProductRow[]>(`/reports/top-products${params}&limit=5`).subscribe({
            next: (data) => {
                if (generation !== this.loadGeneration) return;
                this.topProducts = data;
                this.topProductsChartOptions = {
                    ...this.topProductsChartOptions,
                    series: data.map((row) => row.quantity),
                    labels: data.map((row) => row.name)
                };
                checkCompleted();
            },
            error: () => checkCompleted('Productos más vendidos')
        });

        this.api
            .get<InventoryValueSummary>(`/reports/inventory-value${this.filterBranchId ? '?branch_id=' + this.filterBranchId : ''}`)
            .subscribe({
                next: (data) => {
                    if (generation !== this.loadGeneration) return;
                    this.inventoryValue = data;
                    checkCompleted();
                },
                error: () => checkCompleted('Valor del inventario')
            });

        this.api.get<FinancialSummary>(`/reports/financial-summary${params}`).subscribe({
            next: (data) => {
                if (generation !== this.loadGeneration) return;
                this.financialSummary = data;
                checkCompleted();
            },
            error: () => checkCompleted('Resumen financiero')
        });

        this.api.get<InventoryTurnoverRow[]>(`/reports/inventory-turnover${params}&limit=10&sort_by=highest`).subscribe({
            next: (data) => {
                if (generation !== this.loadGeneration) return;
                this.inventoryTurnover = data;
                checkCompleted();
            },
            error: () => checkCompleted('Rotación de inventario')
        });

        this.api.get<SalesByCategoryRow[]>(`/reports/sales-by-category${params}`).subscribe({
            next: (data) => {
                if (generation !== this.loadGeneration) return;
                this.salesByCategory = data;
                this.categoryChartOptions = {
                    ...this.categoryChartOptions,
                    series: data.map((row) => row.revenue),
                    labels: data.map((row) => row.category_name)
                };
                checkCompleted();
            },
            error: () => checkCompleted('Ventas por categoría')
        });

        this.api.get<DailyCloseSummary>(`/reports/daily-close${this.getDailyCloseParams()}`).subscribe({
            next: (data) => {
                if (generation !== this.loadGeneration) return;
                this.dailyClose = data;
                checkCompleted();
            },
            error: () => checkCompleted('Cierre diario')
        });

        this.api.get<PosOperationsSummary>(`/reports/pos-operations${this.getPosOperationsParams()}`).subscribe({
            next: (data) => {
                if (generation !== this.loadGeneration) return;
                this.posOperations = data;
                checkCompleted();
            },
            error: () => checkCompleted('Operación POS')
        });
    }

    setTab(tab: string) {
        this.activeTab = tab;
    }

    exportToCSV(type: string) {
        if (this.isLoading || this.reportLoadErrors.length || this.filterError) return;
        let columns: string[] = [];
        let rows: Array<Array<string | number>> = [];
        let filename = '';

        if (type === 'top-products') {
            columns = ['Producto', 'Cantidad Vendida', `Ingresos (${this.currencySymbol})`];
            rows = this.topProducts.map((item) => [item.name, item.quantity, item.revenue]);
            filename = 'top_productos';
        } else if (type === 'inventory-turnover') {
            columns = ['Producto', 'Stock Actual', 'Cantidad Vendida', 'Tasa de Rotacion'];
            rows = this.inventoryTurnover.map((item) => [item.product_name, item.stock, item.sold_quantity, item.turnover_rate.toFixed(2)]);
            filename = 'rotacion_inventario';
        } else if (type === 'sales-by-category') {
            columns = ['Categoria', `Ingresos (${this.currencySymbol})`];
            rows = this.salesByCategory.map((item) => [item.category_name, item.revenue]);
            filename = 'ventas_categorias';
        } else if (type === 'daily-close') {
            columns = ['Fecha', 'Sucursal', 'Ventas', `Bruto (${this.currencySymbol})`, `Efectivo (${this.currencySymbol})`, `Tarjeta (${this.currencySymbol})`, `Credito (${this.currencySymbol})`, 'Devoluciones', `Total Devoluciones (${this.currencySymbol})`, `Neto (${this.currencySymbol})`, 'Cajas Abiertas', 'Cajas Cerradas', `Apertura Caja (${this.currencySymbol})`, `Esperado (${this.currencySymbol})`, `Contado (${this.currencySymbol})`, `Diferencia (${this.currencySymbol})`, 'Cajas Abiertas Ahora'];
            rows = [[
                this.dailyClose.date,
                this.dailyClose.branch_id || 'todas',
                this.dailyClose.sales_count,
                this.dailyClose.gross_sales,
                this.dailyClose.payments_cash,
                this.dailyClose.payments_card,
                this.dailyClose.payments_credit,
                this.dailyClose.returns_count,
                this.dailyClose.total_refunds,
                this.dailyClose.net_sales,
                this.dailyClose.sessions_opened_count,
                this.dailyClose.sessions_closed_count,
                this.dailyClose.opening_amount_total,
                this.dailyClose.expected_amount_total,
                this.dailyClose.counted_amount_total,
                this.dailyClose.over_short_total,
                this.dailyClose.open_sessions_now
            ]];
            filename = 'cierre_diario';
        } else if (type === 'pos-operations') {
            columns = ['Fecha', 'Sucursal', 'Cajas Abiertas', 'Cajas Cerradas', 'Cajas Reabiertas', 'Abiertas Ahora', `Esperado (${this.currencySymbol})`, `Contado (${this.currencySymbol})`, `Diferencia (${this.currencySymbol})`, `Umbral Alerta (${this.currencySymbol})`, 'Cajas en Alerta', `Cobro Efectivo (${this.currencySymbol})`, `Cobro Tarjeta (${this.currencySymbol})`, `Cobro Credito (${this.currencySymbol})`];
            rows = [[
                this.posOperations.date,
                this.posOperations.branch_id || 'todas',
                this.posOperations.sessions_opened,
                this.posOperations.sessions_closed,
                this.posOperations.sessions_reopened,
                this.posOperations.sessions_open_now,
                this.posOperations.expected_total,
                this.posOperations.counted_total,
                this.posOperations.over_short_total,
                this.posOperations.alert_threshold,
                this.posOperations.alert_sessions_count,
                this.posOperations.payments_cash,
                this.posOperations.payments_card,
                this.posOperations.payments_credit
            ]];
            filename = 'operacion_pos';
        }

        if (columns.length === 0) return;

        const csvCell = (value: string | number): string => {
            let normalized = String(value ?? '');
            if (typeof value === 'string' && /^[=+\-@\t\r\n]/.test(normalized)) normalized = `'${normalized}`;
            return `"${normalized.replace(/"/g, '""')}"`;
        };
        const csvContent = '\uFEFF' + [columns, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
        const encodedUri = URL.createObjectURL(new Blob([csvContent], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = encodedUri;
        link.download = `${filename}_${this.getCompanyToday()}.csv`;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(encodedUri), 1000);
    }
}
