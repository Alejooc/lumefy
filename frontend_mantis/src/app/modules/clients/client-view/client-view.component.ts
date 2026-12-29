import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { AuthService } from '../../../core/services/auth.service';
import { AccountPaymentPayload, PaymentAttempt, PaymentAttempts, paymentIdentity } from '../../../core/services/payment-attempts';
import { choosePaymentRecovery } from '../../../core/services/payment-recovery';
import {
    ClientSaleItem,
    ClientService,
    ClientStatement,
    ClientStats,
    ClientTimelineEntry
} from '../client.service';
import { Client } from '../client.model';
import { formatCompanyDate } from '../../../core/utils/company-date';

@Component({
    selector: 'app-client-view',
    templateUrl: './client-view.component.html',
    styleUrls: ['./client-view.component.scss'],
    standalone: false
})
export class ClientViewComponent implements OnInit {
    private auth = inject(AuthService);
    private readonly payments = new PaymentAttempts('client', paymentIdentity(this.auth.currentUserValue));
    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private clientService = inject(ClientService);
    private fb = inject(FormBuilder);
    private sweetAlert = inject(SweetAlertService);
    private cdr = inject(ChangeDetectorRef);

    clientId = '';
    readonly canManageClients = !!(this.auth.currentUserValue?.role?.permissions?.['manage_clients'] ||
        this.auth.currentUserValue?.role?.permissions?.['all']);
    readonly canViewSales = !!(this.auth.currentUserValue?.role?.permissions?.['view_sales'] ||
        this.auth.currentUserValue?.role?.permissions?.['manage_sales'] || this.auth.currentUserValue?.role?.permissions?.['all']);
    returnQueryParams: Record<string, string | number> = {};
    client: Client | null = null;
    statement: ClientStatement | null = null;
    stats: ClientStats | null = null;
    timeline: ClientTimelineEntry[] = [];
    sales: ClientSaleItem[] = [];
    salesPage = 0;
    salesSearch = '';
    appliedSalesSearch = '';
    readonly salesPageSize = 20;
    salesTotal = 0;
    get salesPageCount(): number { return Math.ceil(this.salesTotal / this.salesPageSize); }
    get saleReturnUrl(): string {
        const params = new URLSearchParams();
        for (const [key, value] of Object.entries(this.returnQueryParams)) params.set(key, String(value));
        params.set('tab', 'sales');
        if (this.salesPage) params.set('salesPage', String(this.salesPage));
        return '/clients/view/' + encodeURIComponent(this.clientId) + '?' + params.toString();
    }
    private salesRequest = 0;

    isLoading = true;
    clientLoadError = '';
    isLoadingStatement = false;
    statementLoadError = '';
    isLoadingStats = false;
    statsLoadError = '';
    isLoadingTimeline = false;
    timelineLoadError = '';
    isLoadingSales = false;
    salesLoadError = '';
    isSubmittingPayment = false;
    isSubmittingActivity = false;
    activityError = '';

    activeTab = 'general';
    readonly tabs = [
        { id: 'general', label: 'General', icon: 'ti-user' },
        { id: 'timeline', label: 'Línea de tiempo', icon: 'ti-list' },
        { id: 'sales', label: 'Ventas', icon: 'ti-shopping-cart' },
        { id: 'statement', label: 'Estado de cuenta', icon: 'ti-file-text' }
    ];
    activityForm: FormGroup;

    currencySymbol = '$';

    statusLabel(status: string): string {
        const labels: Record<string, string> = { active: 'Activo', inactive: 'Inactivo', prospective: 'Prospecto', at_risk: 'En riesgo' };
        return labels[status] || 'Sin estado';
    }

    saleStatusLabel(status: string): string {
        return ({ QUOTE: 'Cotización', DRAFT: 'Borrador', CONFIRMED: 'Confirmada', PICKING: 'En preparación',
            PACKING: 'Empacada', DISPATCHED: 'Despachada', DELIVERED: 'Entregada',
            COMPLETED: 'Completada', CANCELLED: 'Cancelada' } as Record<string, string>)[status] || status;
    }

    formatCompanyTimestamp(value: string | null | undefined): string {
        return formatCompanyDate(value, this.auth.currentCompanyValue?.timezone || 'America/Bogota');
    }

    paymentForm: FormGroup;
    showPaymentModal = false;
    paymentError = '';
    private paymentModalTrigger: HTMLElement | null = null;

    constructor() {
        this.paymentForm = this.fb.group({
            amount: [null, [Validators.required, Validators.min(0.01)]],
            reference_id: ['', [Validators.maxLength(80)]],
            description: ['Abono a cuenta', [Validators.required, Validators.minLength(3), Validators.maxLength(160)]]
        });

        this.activityForm = this.fb.group({
            type: ['NOTE', Validators.required],
            content: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(500)]]
        });
    }

    ngOnInit(): void {
        this.auth.currentCompany.subscribe(company => {
            if (company && company.currency_symbol) {
                this.currencySymbol = company.currency_symbol;
                this.cdr.detectChanges();
            }
        });

        const queryParams = this.route.snapshot.queryParamMap;
        const tab = queryParams.get('tab');
        if (tab && this.tabs.some(item => item.id === tab)) this.activeTab = tab;
        const salesPage = Number(queryParams.get('salesPage') || 0);
        this.salesPage = Number.isInteger(salesPage) && salesPage >= 0 && salesPage <= 10000 ? salesPage : 0;
        const returnSearch = queryParams.get('q');
        const returnStatus = queryParams.get('status');
        const returnSkip = Number(queryParams.get('skip') || 0);
        this.returnQueryParams = {
            ...(returnSearch ? { q: returnSearch } : {}),
            ...(returnStatus ? { status: returnStatus } : {}),
            ...(Number.isFinite(returnSkip) && returnSkip > 0 ? { skip: returnSkip } : {})
        };
        const routeClientId = this.route.snapshot.paramMap.get('id');
        if (routeClientId) {
            this.clientId = routeClientId;
            this.loadAll();
        } else {
            this.router.navigate(['/clients']);
        }
    }

    loadAll() {
        this.loadClient();
        this.loadStatement();
        this.loadStats();
        this.loadTimeline();
        this.loadSales();
    }

    loadClient() {
        this.isLoading = true;
        this.clientLoadError = '';
        this.clientService.getClient(this.clientId).subscribe({
            next: (data) => {
                this.client = data;
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: (error) => {
                this.isLoading = false;
                this.clientLoadError = error?.status === 404
                    ? 'No se encontró este cliente.'
                    : 'No se pudo cargar el cliente.';
                this.cdr.detectChanges();
            }
        });
    }

    loadStatement() {
        this.isLoadingStatement = true;
        this.statementLoadError = '';
        this.clientService.getStatement(this.clientId).subscribe({
            next: (data) => {
                this.statement = data;
                this.isLoadingStatement = false;
                if (this.client) {
                    this.client.current_balance = data.current_balance;
                }
                this.cdr.detectChanges();
            },
            error: () => {
                this.isLoadingStatement = false;
                this.statementLoadError = 'No se pudo cargar el estado financiero del cliente.';
                this.cdr.detectChanges();
            }
        });
    }

    loadStats() {
        this.isLoadingStats = true;
        this.statsLoadError = '';
        this.clientService.getStats(this.clientId).subscribe({
            next: (data) => {
                this.stats = data;
                this.isLoadingStats = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.isLoadingStats = false;
                this.statsLoadError = 'No se pudieron cargar los indicadores del cliente.';
                this.cdr.detectChanges();
            }
        });
    }

    loadTimeline() {
        this.isLoadingTimeline = true;
        this.timelineLoadError = '';
        this.clientService.getTimeline(this.clientId).subscribe({
            next: (data) => {
                this.timeline = data;
                this.isLoadingTimeline = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.isLoadingTimeline = false;
                this.timelineLoadError = 'No se pudo cargar la actividad del cliente.';
                this.cdr.detectChanges();
            }
        });
    }

    loadSales() {
        const request = ++this.salesRequest;
        this.isLoadingSales = true;
        this.salesLoadError = '';
        this.clientService.getSales(this.clientId, {
            skip: String(this.salesPage * this.salesPageSize), limit: String(this.salesPageSize),
            search: this.appliedSalesSearch
        }).subscribe({
            next: (data) => {
                if (request !== this.salesRequest) return;
                this.salesTotal = Number(data['total'] ?? data.items.length);
                const lastPage = Math.max(0, Math.ceil(this.salesTotal / this.salesPageSize) - 1);
                if (this.salesPage > lastPage) { this.salesPage = lastPage; this.loadSales(); return; }
                this.sales = data.items;
                this.isLoadingSales = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (request !== this.salesRequest) return;
                this.isLoadingSales = false;
                this.salesLoadError = 'No se pudieron cargar las ventas del cliente.';
                this.cdr.detectChanges();
            }
        });
    }

    searchSales(): void {
        this.appliedSalesSearch = this.salesSearch.trim();
        this.salesPage = 0;
        this.loadSales();
    }

    changeSalesPage(page: number): void {
        if (this.isLoadingSales || page < 0 || page * this.salesPageSize >= this.salesTotal) return;
        this.salesPage = page;
        this.loadSales();
    }

    setTab(tab: string) {
        this.activeTab = tab;
        this.cdr.detectChanges();
    }

    onTabKey(event: KeyboardEvent, index: number): void {
        const count = this.tabs.length;
        const next = event.key === 'ArrowRight' ? (index + 1) % count
            : event.key === 'ArrowLeft' ? (index + count - 1) % count
            : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : -1;
        if (next < 0) return;
        event.preventDefault();
        this.setTab(this.tabs[next].id);
        document.getElementById('client-tab-' + this.tabs[next].id)?.focus();
    }

    get hasPendingPayment(): boolean { return !!this.payments.get(this.clientId); }

    chooseRecovery(amount: number): Promise<'retry' | 'discard' | 'cancel'> {
        return choosePaymentRecovery(amount, this.auth.currentCompanyValue?.currency || 'USD');
    }

    async recoverPayment(): Promise<void> {
        const id = this.clientId;
        const attempt = this.payments.get(id);
        if (!attempt || this.isSubmittingPayment) return;
        const action = await this.chooseRecovery(attempt.payload.amount);
        if (id !== this.clientId) return;
        if (action === 'discard') { this.payments.confirmed(id); this.cdr.detectChanges(); }
        if (action === 'retry') this.sendPayment(id, attempt);
    }

    openPaymentModal(event?: Event) {
        if (!this.canManageClients) return;
        if (this.isSubmittingPayment) return;
        if (this.hasPendingPayment) { void this.recoverPayment(); return; }
        if (!this.statement || this.isLoadingStatement || this.statementLoadError) return;
        this.paymentModalTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
        this.paymentError = '';
        this.paymentForm.reset({
            amount: this.statement?.current_balance > 0 ? this.statement.current_balance : null,
            description: 'Abono a cuenta',
            reference_id: ''
        });
        this.showPaymentModal = true;
        setTimeout(() => requestAnimationFrame(() => document.getElementById('client-payment-amount')?.focus()), 0);
    }

    closePaymentModal() {
        this.showPaymentModal = false;
        requestAnimationFrame(() => this.paymentModalTrigger?.focus());
    }

    onPaymentModalKeydown(event: KeyboardEvent): void {
        const dialog = event.currentTarget as HTMLElement;
        if (event.key === 'Escape') {
            event.preventDefault();
            this.closePaymentModal();
            return;
        }
        if (event.key !== 'Tab') return;

        const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ));
        if (!focusable.length) {
            event.preventDefault();
            return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
            event.preventDefault();
            last.focus();
        } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
            event.preventDefault();
            first.focus();
        }
    }

    submitPayment() {
        if (!this.canManageClients) return;
        if (this.isSubmittingPayment) return;
        if (this.hasPendingPayment) { this.closePaymentModal(); void this.recoverPayment(); return; }
        if (this.paymentForm.invalid) {
            this.paymentForm.markAllAsTouched();
            return;
        }

        this.isSubmittingPayment = true;
        this.paymentError = '';
        const paymentData = {
            amount: this.paymentForm.getRawValue().amount,
            reference_id: this.paymentForm.getRawValue().reference_id?.trim() || undefined,
            description: this.paymentForm.getRawValue().description?.trim()
        } as AccountPaymentPayload;

        const paidId = this.clientId;
        this.sendPayment(paidId, this.payments.start(paidId, paymentData));
    }

    private sendPayment(paidId: string, attempt: PaymentAttempt<AccountPaymentPayload>): void {
        this.isSubmittingPayment = true;
        this.clientService.registerPayment(paidId, attempt.payload, attempt.key).subscribe({
            next: () => {
                this.payments.confirmed(paidId);
                if (paidId !== this.clientId) { this.isSubmittingPayment = false; return; }
                this.sweetAlert.success('Pago Registrado', 'El abono se registró correctamente.');
                this.isSubmittingPayment = false;
                this.closePaymentModal();
                this.loadAll();
            },
            error: (err) => {
                this.isSubmittingPayment = false;
                if (err.status === 400 || err.status === 422) {
                    this.payments.confirmed(paidId);
                    this.paymentError = typeof err.error?.detail === 'string' ? err.error.detail : 'Revisa los datos del abono e inténtalo de nuevo.';
                    this.cdr.detectChanges();
                    return;
                }
                this.closePaymentModal();
                this.cdr.detectChanges();
                this.sweetAlert.error('Error', err.error?.detail || 'No se pudo registrar el pago.');
            }
        });
    }

    submitActivity() {
        if (!this.canManageClients || this.isSubmittingActivity) return;
        if (this.activityForm.invalid) {
            this.activityForm.markAllAsTouched();
            return;
        }
        this.isSubmittingActivity = true;
        this.activityError = '';
        this.clientService.createActivity(this.clientId, {
            ...this.activityForm.getRawValue(),
            content: this.activityForm.getRawValue().content?.trim()
        }).subscribe({
            next: () => {
                this.isSubmittingActivity = false;
                this.activityForm.reset({ type: 'NOTE', content: '' });
                this.loadTimeline();
                this.sweetAlert.success('Actividad registrada');
            },
            error: () => {
                this.isSubmittingActivity = false;
                this.activityError = 'No se pudo guardar la actividad. Conservamos los datos para que puedas reintentar.';
                this.cdr.detectChanges();
            }
        });
    }
}
