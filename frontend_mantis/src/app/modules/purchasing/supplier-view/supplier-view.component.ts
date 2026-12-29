import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { AccountPaymentPayload, PaymentAttempt, PaymentAttempts, paymentIdentity } from '../../../core/services/payment-attempts';
import { choosePaymentRecovery } from '../../../core/services/payment-recovery';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { AuthService } from '../../../core/services/auth.service';
import { formatCompanyDate } from '../../../core/utils/company-date';
import { Supplier } from '../../../core/services/supplier.service';
import { PermissionService } from '../../../core/services/permission.service';
import { DestroyRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, takeUntil } from 'rxjs';

interface SupplierStatement {
    current_balance: number;
    entries: SupplierStatementEntry[];
}

interface SupplierStatementEntry {
    created_at: string;
    type: 'CHARGE' | 'PAYMENT' | string;
    description: string;
    reference_id?: string | null;
    amount: number;
    balance_after: number;
}

interface SupplierProductOffer {
    id: string;
    product_id: string;
    product_name?: string | null;
    variant_id?: string | null;
    variant_name?: string | null;
    supplier_sku?: string | null;
    unit_cost?: number | null;
    currency?: string | null;
    is_preferred: boolean;
}

interface SupplierPurchaseSummary {
    id: string;
    status: string;
    total_amount: number;
    created_at: string;
    reference_number?: string | null;
}

interface SupplierIntegrationSummary {
    id: string;
    name: string;
    provider_key: string;
    status: string;
    last_synced_at?: string | null;
    default_supplier_id?: string | null;
}

@Component({
    selector: 'app-supplier-view',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent, CommonModule, RouterModule, ReactiveFormsModule, RequestFeedbackComponent],
    templateUrl: './supplier-view.component.html',
    styleUrls: ['./supplier-view.component.scss']
})
export class SupplierViewComponent implements OnInit {
    private auth = inject(AuthService);
    private readonly payments = new PaymentAttempts('supplier', paymentIdentity(this.auth.currentUserValue));
    supplierId: string | null = null;
    supplier: Supplier | null = null;
    private permissions = inject(PermissionService);
    private destroyRef = inject(DestroyRef);
    private supplierChanged = new Subject<void>();

    get canManageInventory() { return this.permissions.hasPermission('manage_inventory'); }
    get canManageCompany() { return this.permissions.hasPermission('manage_company'); }
    get canViewPurchases() { return this.permissions.hasPermission('view_inventory') || this.canManageInventory; }
    statement: SupplierStatement | null = null;
    productOffers: SupplierProductOffer[] = [];
    purchases: SupplierPurchaseSummary[] = [];
    statementSearch = '';
    offerSearch = '';
    statementPage = 0;
    offerPage = 0;
    readonly detailPageSize = 50;
    hasNextStatement = false;
    hasNextOffers = false;
    purchasePage = 0;
    readonly purchasePageSize = 50;
    hasNextPurchases = false;
    supplierConnections: SupplierIntegrationSummary[] = [];
    isLoadingProducts = false;
    isLoadingPurchases = false;
    isLoadingConnections = false;
    productOffersError = '';
    purchasesError = '';
    connectionsError = '';
    isLoading = true;
    supplierLoadError = "";
    supplierCanRetry = true;
    isLoadingStatement = false;
    statementLoadError = '';
    isSubmittingPayment = false;
    paymentError = '';
    activeTab = 'general';

    currencySymbol = '$';

    paymentForm: FormGroup;
    showPaymentModal = false;
    private paymentModalTrigger: HTMLElement | null = null;

    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private api = inject(ApiService);
    private fb = inject(FormBuilder);
    private sweetAlert = inject(SweetAlertService);
    private cdr = inject(ChangeDetectorRef);

    constructor() {
        this.paymentForm = this.fb.group({
            amount: [null, [Validators.required, Validators.min(0.01)]],
            reference_id: [''],
            description: ['Abono a proveedor', [Validators.required, Validators.minLength(3), Validators.maxLength(160)]]
        });
    }

    ngOnInit(): void {
        this.auth.currentCompany.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((company) => {
            if (company && company.currency_symbol) {
                this.currencySymbol = company.currency_symbol;
                this.cdr.detectChanges();
            }
        });

        this.route.paramMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
            this.supplierChanged.next();
            this.supplier = null;
            this.statement = null;
            this.productOffers = [];
            this.purchases = [];
            this.statementSearch = '';
            this.offerSearch = '';
            this.statementPage = 0;
            this.offerPage = 0;
            this.hasNextStatement = false;
            this.hasNextOffers = false;
            this.purchasePage = 0;
            this.hasNextPurchases = false;
            this.supplierConnections = [];
            this.activeTab = 'general';
            this.showPaymentModal = false;
            this.isLoading = true;
            this.supplierId = params.get('id');
            if (this.supplierId) {
                this.loadSupplier();
                if (this.canManageInventory) { this.loadStatement(); this.loadProductOffers(); }
                if (this.canViewPurchases) this.loadPurchases();
                if (this.canManageCompany) this.loadSupplierConnections();
            } else {
                this.router.navigate(['/purchasing/suppliers']);
            }
        });
    }

    loadSupplier() {
        if (!this.supplierId) return;
        this.isLoading = true;
        this.supplierLoadError = "";
        this.supplierCanRetry = true;
        this.api.get<Supplier>(`/suppliers/${this.supplierId}`).pipe(
            takeUntil(this.supplierChanged), takeUntilDestroyed(this.destroyRef)
        ).subscribe({
            next: (data) => {
                this.supplier = data;
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: (error) => {
                this.isLoading = false;
                this.supplierCanRetry = ![403, 404].includes(error?.status);
                this.supplierLoadError = error?.status === 403 ? 'No tienes permiso para ver este proveedor.'
                    : error?.status === 404 ? 'Este proveedor ya no está disponible.'
                    : 'No pudimos cargar el proveedor.';
                this.cdr.detectChanges();
            }
        });
    }

    loadStatement() {
        if (!this.canManageInventory || !this.supplierId) return;
        this.statement = null;
        this.isLoadingStatement = true;
        this.statementLoadError = '';
        this.api.get<SupplierStatement>(`/suppliers/${this.supplierId}/statement?skip=${this.statementPage * this.detailPageSize}&limit=${this.detailPageSize + 1}&search=${encodeURIComponent(this.statementSearch)}`, undefined, true).pipe(
            takeUntil(this.supplierChanged), takeUntilDestroyed(this.destroyRef)
        ).subscribe({
            next: (data) => {
                this.hasNextStatement = data.entries.length > this.detailPageSize;
                this.statement = { ...data, entries: data.entries.slice(0, this.detailPageSize) };
                this.isLoadingStatement = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.isLoadingStatement = false;
                this.statementLoadError = 'No se pudo cargar el estado de cuenta del proveedor.';
                this.cdr.detectChanges();
            }
        });
    }

    loadProductOffers() {
        if (!this.canManageInventory || !this.supplierId) return;
        this.isLoadingProducts = true;
        this.productOffersError = '';
        this.api.get<SupplierProductOffer[]>(`/supplier-product-links/?supplier_id=${encodeURIComponent(this.supplierId)}&skip=${this.offerPage * this.detailPageSize}&limit=${this.detailPageSize + 1}&search=${encodeURIComponent(this.offerSearch)}`, undefined, true)
            .pipe(takeUntil(this.supplierChanged), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: offers => {
                    this.hasNextOffers = offers.length > this.detailPageSize;
                    this.productOffers = offers.slice(0, this.detailPageSize);
                    this.isLoadingProducts = false;
                    this.cdr.detectChanges();
                },
                error: () => { this.isLoadingProducts = false; this.productOffersError = 'No se pudieron cargar las referencias del proveedor.'; this.cdr.detectChanges(); }
            });
    }

    searchStatement(event: Event, value: string): void {
        event.preventDefault();
        this.statementSearch = value.trim();
        this.statementPage = 0;
        this.loadStatement();
    }

    searchOffers(event: Event, value: string): void {
        event.preventDefault();
        this.offerSearch = value.trim();
        this.offerPage = 0;
        this.loadProductOffers();
    }

    formatEntryDate(value: string): string {
        return formatCompanyDate(value, this.auth.currentCompanyValue?.timezone || 'America/Bogota');
    }

    entryType(type: string): string {
        return ({ CHARGE: 'Cargo', PAYMENT: 'Abono', REFUND: 'Reembolso', ADJUSTMENT: 'Ajuste' } as Record<string, string>)[type] || type;
    }

    changeStatementPage(page: number): void {
        if (this.isLoadingStatement || page < 0 || (page > this.statementPage && !this.hasNextStatement)) return;
        this.statementPage = page;
        this.loadStatement();
    }

    changeOfferPage(page: number): void {
        if (this.isLoadingProducts || page < 0 || (page > this.offerPage && !this.hasNextOffers)) return;
        this.offerPage = page;
        this.loadProductOffers();
    }

    loadPurchases(): void {
        if (!this.canViewPurchases || !this.supplierId) return;
        this.isLoadingPurchases = true;
        this.purchasesError = '';
        this.api.get<SupplierPurchaseSummary[]>(`/purchases/?supplier_id=${encodeURIComponent(this.supplierId)}&skip=${this.purchasePage * this.purchasePageSize}&limit=${this.purchasePageSize + 1}`, undefined, true)
            .pipe(takeUntil(this.supplierChanged), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: rows => {
                    this.hasNextPurchases = rows.length > this.purchasePageSize;
                    this.purchases = rows.slice(0, this.purchasePageSize);
                    this.isLoadingPurchases = false;
                    this.cdr.detectChanges();
                },
                error: () => { this.isLoadingPurchases = false; this.purchasesError = 'No se pudieron cargar las compras de este proveedor.'; this.cdr.detectChanges(); }
            });
    }

    changePurchasePage(page: number): void {
        if (this.isLoadingPurchases || page < 0 || (page > this.purchasePage && !this.hasNextPurchases)) return;
        this.purchasePage = page;
        this.loadPurchases();
    }

    purchaseStatus(status: string): string {
        return ({ DRAFT: 'Borrador', VALIDATION: 'Validación', CONFIRMED: 'Confirmada',
            PARTIAL: 'Recepción parcial', RECEIVED: 'Recibida', CANCELLED: 'Cancelada' } as Record<string, string>)[status] || status;
    }

    loadSupplierConnections(): void {
        if (!this.canManageCompany || !this.supplierId) return;
        this.isLoadingConnections = true;
        this.connectionsError = '';
        this.api.get<SupplierIntegrationSummary[]>('/integrations/sources')
            .pipe(takeUntil(this.supplierChanged), takeUntilDestroyed(this.destroyRef))
            .subscribe({
                next: sources => {
                    this.supplierConnections = sources.filter(source => source.default_supplier_id === this.supplierId);
                    this.isLoadingConnections = false;
                    this.cdr.detectChanges();
                },
                error: () => { this.isLoadingConnections = false; this.connectionsError = 'No se pudieron cargar las conexiones de este proveedor.'; this.cdr.detectChanges(); }
            });
    }

    setTab(tab: string) {
        this.activeTab = tab;
    }

    get tabs(): { id: string; label: string }[] {
        return [
            { id: 'general', label: 'Información general' },
            ...(this.canManageInventory ? [{ id: 'statement', label: 'Estado de cuenta' }, { id: 'products', label: 'Productos y referencias' }] : []),
            ...(this.canViewPurchases ? [{ id: 'purchases', label: 'Compras' }] : []),
            ...(this.canManageCompany ? [{ id: 'connections', label: 'Conexiones' }] : [])
        ];
    }

    onTabKey(event: KeyboardEvent, index: number): void {
        const count = this.tabs.length;
        const next = event.key === 'ArrowRight' ? (index + 1) % count
            : event.key === 'ArrowLeft' ? (index + count - 1) % count
            : event.key === 'Home' ? 0 : event.key === 'End' ? count - 1 : -1;
        if (next < 0) return;
        event.preventDefault();
        this.setTab(this.tabs[next].id);
        document.getElementById('supplier-tab-' + this.tabs[next].id)?.focus();
    }

    connectionStatus(status: string): string {
        return ({ CONNECTED: 'Conectada', DISABLED: 'Deshabilitada', ERROR: 'Con errores', DRAFT: 'Borrador' } as Record<string, string>)[status] || status;
    }

    get hasPendingPayment(): boolean { return !!this.supplierId && !!this.payments.get(this.supplierId); }

    chooseRecovery(amount: number): Promise<'retry' | 'discard' | 'cancel'> {
        return choosePaymentRecovery(amount, this.auth.currentCompanyValue?.currency || 'USD');
    }

    async recoverPayment(): Promise<void> {
        const id = this.supplierId;
        const attempt = id && this.payments.get(id);
        if (!id || !attempt || !this.canManageInventory || this.isSubmittingPayment) return;
        const action = await this.chooseRecovery(attempt.payload.amount);
        if (id !== this.supplierId) return;
        if (action === 'discard') { this.payments.confirmed(id); this.cdr.detectChanges(); }
        if (action === 'retry') this.sendPayment(id, attempt);
    }

    openPaymentModal(event?: Event) {
        if (this.isSubmittingPayment) return;
        if (this.hasPendingPayment) { void this.recoverPayment(); return; }
        if (!this.canManageInventory || !this.statement || this.statement.current_balance <= 0 || this.isSubmittingPayment) return;
        this.paymentModalTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
        this.paymentError = '';
        this.paymentForm.get('amount')?.setValidators([Validators.required, Validators.min(0.01), Validators.max(this.statement.current_balance)]);
        this.paymentForm.get('reference_id')?.setValidators([Validators.maxLength(80)]);
        this.paymentForm.reset({
            amount: this.statement?.current_balance > 0 ? this.statement.current_balance : null,
            description: 'Abono a proveedor',
            reference_id: ''
        });
        this.showPaymentModal = true;
        setTimeout(() => requestAnimationFrame(() => document.getElementById('supplier-payment-amount')?.focus()), 0);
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
        if (this.isSubmittingPayment) return;
        if (this.hasPendingPayment) { this.closePaymentModal(); void this.recoverPayment(); return; }
        if (!this.canManageInventory || !this.showPaymentModal || !this.statement || this.paymentForm.invalid || this.isSubmittingPayment) return;

        this.isSubmittingPayment = true;
        const paymentData = { ...this.paymentForm.value, description: String(this.paymentForm.value.description || '').trim(),
            reference_id: String(this.paymentForm.value.reference_id || '').trim() };
        if (paymentData.description.length < 3) {
            this.isSubmittingPayment = false;
            this.paymentError = 'La descripción debe contener al menos 3 caracteres.';
            return;
        }
        this.paymentError = '';

        const paidId = this.supplierId;
        if (!paidId) { this.isSubmittingPayment = false; return; }
        this.sendPayment(paidId, this.payments.start(paidId, paymentData));
    }

    private sendPayment(paidId: string, attempt: PaymentAttempt<AccountPaymentPayload>): void {
        this.isSubmittingPayment = true;
        this.api.post(`/suppliers/${paidId}/payments`, attempt.payload, attempt.key, true).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: () => {
                this.payments.confirmed(paidId);
                this.sweetAlert.success('Abono registrado', 'El abono al proveedor se registró correctamente.');
                this.isSubmittingPayment = false;
                if (paidId !== this.supplierId) return;
                this.closePaymentModal();
                this.cdr.detectChanges();

                this.statementPage = 0;
                this.statementSearch = '';
                this.loadStatement();
            },
            error: (err: { status?: number; error?: { detail?: string } }) => {
                this.isSubmittingPayment = false;
                if ([400, 403, 404, 422].includes(err.status || 0)) {
                    this.payments.confirmed(paidId);
                    this.paymentError = typeof err.error?.detail === 'string' ? err.error.detail : 'Revisa los datos del abono.';
                    this.showPaymentModal = true;
                } else {
                    this.closePaymentModal();
                    this.sweetAlert.error('Respuesta sin confirmar', 'Revisa el pago pendiente antes de registrar otro abono.');
                }
                this.cdr.detectChanges();
            }
        });
    }
}
