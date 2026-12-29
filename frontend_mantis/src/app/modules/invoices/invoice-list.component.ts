import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PermissionService } from '../../core/services/permission.service';
import { InvoicePaymentPayload, PaymentAttempt, PaymentAttempts, paymentIdentity } from '../../core/services/payment-attempts';
import { choosePaymentRecovery } from '../../core/services/payment-recovery';
import { AuthService } from '../../core/services/auth.service';
import Swal from 'src/app/theme/shared/services/panel-alert';

import { Invoice, InvoiceService, InvoiceStatus, InvoiceType } from '../../core/services/invoice.service';
import { SaleService } from '../../core/services/sale.service';
import { PurchaseOrder, PurchaseService } from '../../core/services/purchase.service';
import { SkeletonComponent } from '../../theme/shared/components/skeleton/skeleton.component';
import { RequestFeedbackComponent } from '../../theme/shared/components/request-feedback/request-feedback.component';

interface InvoiceSourceOption {
  id: string;
  type: InvoiceType;
  reference: string;
  party: string;
  branch: string;
  date: string;
  total: number;
  status: string;
}

@Component({
  selector: 'app-invoice-list',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule, SkeletonComponent, RequestFeedbackComponent],
  templateUrl: './invoice-list.component.html',
  styles: [`
    .btn-primary { background-color: #0958d9; border-color: #0958d9; color: #fff; }
    :is(button, input, select):focus-visible { outline: 2px solid #0958d9; outline-offset: 2px; }
    .invoice-cards { display: none; }
    .invoice-card { border: 1px solid #dee2e6; border-radius: .5rem; padding: 1rem; margin-bottom: .75rem; }
    .invoice-card-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: .5rem; }
    .invoice-card-heading strong { overflow-wrap: anywhere; }
    .invoice-card-data { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .75rem; margin: 1rem 0; }
    .invoice-card-data dt { color: #5c6670; font-size: .8125rem; font-weight: 600; }
    .invoice-card-data dd { margin: .15rem 0 0; overflow-wrap: anywhere; }
    .invoice-card-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
    .invoice-source-results { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr)); gap: .5rem; max-height: 22rem; overflow: auto; }
    .invoice-source-option { display: grid; gap: .25rem; padding: .75rem; text-align: left; border: 1px solid #dee2e6; border-radius: .5rem; background: #fff; color: inherit; }
    .invoice-source-option span { color: #5c6670; font-size: .875rem; }
    .invoice-source-option.invoiced { background: #f8f9fa; cursor: not-allowed; opacity: .8; }
    .invoice-source-option.selected { border-color: #0958d9; box-shadow: 0 0 0 2px rgb(9 88 217 / 15%); }
    @media (max-width: 767.98px) { .invoice-cards { display: block; } .invoice-table { display: none; } }
  `]
})
export class InvoiceListComponent implements OnInit, OnDestroy {
  invoices: Invoice[] = [];
  loading = false;
  loadError = '';
  hasLoaded = false;
  loadingMore = false;
  hasMore = false;
  loadMoreError = '';
  filterType = '';
  filterStatus = '';
  invoiceSearch = '';
  sourceType: InvoiceType = 'SALE';
  sourceId = '';
  sourceSearch = '';
  sourceOptions: InvoiceSourceOption[] = [];
  sourceLoading = false;
  sourceError = '';
  dueDate = '';

  private readonly permissions = inject(PermissionService);
  private readonly auth = inject(AuthService);
  readonly currencyCode = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';
  private readonly payments = new PaymentAttempts<InvoicePaymentPayload>('invoice', paymentIdentity(this.auth.currentUserValue));
  readonly invoiceTypes: InvoiceType[] = [
    ...(this.canManageCompany || this.permissions.hasPermission('manage_sales') ? ['SALE' as const] : []),
    ...(this.canManageCompany || this.permissions.hasPermission('manage_inventory') ? ['PURCHASE' as const] : [])
  ];
  private get canManageCompany(): boolean { return this.permissions.hasPermission('manage_company'); }
  canOperate(invoice: Invoice): boolean { return this.invoiceTypes.includes(invoice.type); }
  private readonly invoiceService = inject(InvoiceService);
  private readonly saleService = inject(SaleService, { optional: true });
  private readonly purchaseService = inject(PurchaseService, { optional: true });
  private readonly cdr = inject(ChangeDetectorRef);
  private sourceRequest = 0;
  private invoiceRequest = 0;
  private readonly knownInvoiceSources = new Set<string>();
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  searchInvoices(value: string): void {
    this.invoiceSearch = value;
    this.invoiceRequest++;
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.loadInvoices(), 300);
  }

  ngOnDestroy(): void {
    clearTimeout(this.searchTimer);
    this.invoiceRequest++;
    this.sourceRequest++;
  }

  ngOnInit(): void {
    if (this.invoiceTypes.length) this.sourceType = this.invoiceTypes[0];
    if (this.invoiceTypes.length === 1) this.filterType = this.invoiceTypes[0];
    this.loadInvoices();
    if (this.invoiceTypes.length) this.loadSourceOptions();
  }

  changeSourceType(type: InvoiceType): void {
    if (type === this.sourceType) return;
    this.sourceType = type;
    this.sourceId = '';
    this.sourceOptions = [];
    this.loadSourceOptions();
  }

  loadSourceOptions(): void {
    const request = ++this.sourceRequest;
    this.sourceId = '';
    this.sourceLoading = true;
    this.sourceError = '';
    this.sourceOptions = [];
    const search = this.sourceSearch.trim();
    if (this.sourceType === 'SALE') {
      if (!this.saleService) { this.sourceLoadFailed(request); return; }
      this.saleService.getSales('CONFIRMED', undefined, { search }, 0, 100, true).subscribe({
        next: (sales) => {
          if (request !== this.sourceRequest) return;
          this.sourceOptions = sales.map((sale) => ({ id: sale.id, type: 'SALE',
            reference: `Venta ${sale.id.slice(0, 8)}`, party: sale.client?.name || sale.storefront_customer_name || 'Cliente ocasional',
            branch: sale.branch?.name || 'Sucursal', date: sale.created_at, total: sale.total, status: sale.status }));
          this.sourceLoading = false;
        },
        error: () => this.sourceLoadFailed(request)
      });
      return;
    }
    if (!this.purchaseService) { this.sourceLoadFailed(request); return; }
    this.purchaseService.getPurchases('RECEIVED', search, 0, 100).subscribe({
      next: (purchases) => {
        if (request !== this.sourceRequest) return;
        this.sourceOptions = purchases.map((purchase: PurchaseOrder) => ({ id: purchase.id, type: 'PURCHASE',
          reference: purchase.reference_number || `Compra ${purchase.id.slice(0, 8)}`,
          party: purchase.supplier?.name || 'Proveedor', branch: purchase.branch?.name || 'Sucursal',
          date: purchase.order_date || purchase.created_at, total: purchase.total_amount, status: purchase.status }));
        this.sourceLoading = false;
      },
      error: () => this.sourceLoadFailed(request)
    });
  }

  private sourceLoadFailed(request: number): void {
    if (request !== this.sourceRequest) return;
    this.sourceLoading = false;
    this.sourceError = 'No se pudieron buscar documentos elegibles. Intenta de nuevo.';
  }

  selectSource(source: InvoiceSourceOption): void { this.sourceId = source.id; }

  sourceAlreadyInvoiced(sourceId: string, type: InvoiceType): boolean {
    return this.knownInvoiceSources.has(type + ':' + sourceId);
  }

  private rememberSources(invoices: Invoice[]): void {
    for (const invoice of invoices) {
      if (invoice.sale_id) this.knownInvoiceSources.add('SALE:' + invoice.sale_id);
      if (invoice.purchase_id) this.knownInvoiceSources.add('PURCHASE:' + invoice.purchase_id);
    }
  }

  loadInvoices(): void {
    clearTimeout(this.searchTimer);
    const request = ++this.invoiceRequest;
    this.loading = true;
    this.loadingMore = false;
    this.hasMore = false;
    this.loadMoreError = '';
    this.loadError = '';
    this.invoiceService.list(
      this.filterType ? this.filterType as InvoiceType : undefined,
      this.filterStatus ? this.filterStatus as InvoiceStatus : undefined
    , 0, 100, this.invoiceSearch).subscribe({
      next: (invoices) => {
        if (request !== this.invoiceRequest) return;
        this.invoices = invoices;
        this.rememberSources(invoices);
        this.hasMore = invoices.length === 100;
        this.hasLoaded = true;
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        if (request !== this.invoiceRequest) return;
        this.loading = false;
        this.loadError = 'No se pudieron cargar las facturas. Revisa tu conexión e inténtalo de nuevo.';
        this.cdr.detectChanges();
      }
    });
  }

  loadMoreInvoices(): void {
    if (!this.hasMore || this.loading || this.loadingMore) return;
    const request = this.invoiceRequest;
    this.loadingMore = true;
    this.loadMoreError = '';
    this.invoiceService.list(
      this.filterType ? this.filterType as InvoiceType : undefined,
      this.filterStatus ? this.filterStatus as InvoiceStatus : undefined,
      this.invoices.length, 100, this.invoiceSearch
    ).subscribe({
      next: (page) => {
        if (request !== this.invoiceRequest) return;
        this.invoices = [...this.invoices, ...page];
        this.rememberSources(page);
        this.hasMore = page.length === 100;
        this.loadingMore = false;
        this.cdr.detectChanges();
      },
      error: () => {
        if (request !== this.invoiceRequest) return;
        this.loadingMore = false;
        this.loadMoreError = 'No se pudieron cargar más facturas. Inténtalo de nuevo.';
        this.cdr.detectChanges();
      }
    });
  }

  retryMoreInvoices(): void { this.loadMoreInvoices(); }

  createFromSource(): void {
    if (this.loading || !this.invoiceTypes.includes(this.sourceType)) return;
    if (!this.sourceId.trim()) {
      Swal.fire('Falta el documento', 'Indica el ID de la venta u orden de compra.', 'warning');
      return;
    }
    if (this.sourceAlreadyInvoiced(this.sourceId, this.sourceType)) {
      Swal.fire('Origen ya facturado', 'El documento seleccionado ya tiene una factura. Revisa los documentos antes de crear otra.', 'warning');
      return;
    }
    const payload = this.sourceType === 'SALE'
      ? { type: 'SALE' as const, sale_id: this.sourceId.trim(), due_date: this.dueDate || undefined }
      : { type: 'PURCHASE' as const, purchase_id: this.sourceId.trim(), due_date: this.dueDate || undefined };
    this.loading = true;
    this.invoiceService.createFromSource(payload).subscribe({
      next: (invoice) => {
        this.rememberSources([invoice]);
        this.sourceId = '';
        this.dueDate = '';
        this.loading = false;
        this.loadInvoices();
        Swal.fire('Factura creada', `${invoice.number} quedó en borrador.`, 'success');
      },
      error: (error) => this.handleError(error)
    });
  }

  post(invoice: Invoice): void {
    if (!this.canOperate(invoice) || this.loading) return;
    Swal.fire({
      title: `¿Contabilizar ${invoice.number}?`,
      text: 'Esto generará la cuenta por cobrar o por pagar.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Contabilizar',
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (!result.isConfirmed) return;
      this.loading = true;
      this.invoiceService.post(invoice.id).subscribe({
        next: () => { this.loadInvoices(); Swal.fire('Contabilizada', 'La factura ya afecta cartera.', 'success'); },
        error: (error) => this.handleError(error)
      });
    });
  }

  get pendingPayments(): string[] { return this.payments.pendingScopes(); }

  hasPendingPayment(id: string): boolean { return !!this.payments.get(id); }

  async recoverPayment(id: string): Promise<void> {
    const attempt = this.payments.get(id);
    if (!attempt || this.loading) return;
    const action = await choosePaymentRecovery(attempt.payload.amount, this.currencyCode);
    if (action === 'discard') { this.payments.confirmed(id); this.cdr.detectChanges(); }
    if (action === 'retry') this.sendPayment(id, attempt);
  }

  private sendPayment(id: string, attempt: PaymentAttempt<InvoicePaymentPayload>): void {
    this.loading = true;
    this.invoiceService.registerPayment(id, attempt.payload, attempt.key).subscribe({
      next: () => { this.payments.confirmed(id); this.loadInvoices(); Swal.fire('Pago registrado', 'El saldo de la factura fue actualizado.', 'success'); },
      error: (error) => {
        if (error.status === 400 || error.status === 422) this.payments.confirmed(id);
        this.handleError(error);
      }
    });
  }

  pay(invoice: Invoice): void {
    if (!this.canOperate(invoice) || this.loading) return;
    if (this.hasPendingPayment(invoice.id)) { void this.recoverPayment(invoice.id); return; }
    const pending = invoice.total - invoice.amount_paid;
    Swal.fire({
      title: `Registrar pago · ${invoice.number}`,
      html: `<label for="paymentAmount">Importe</label>
             <input id="paymentAmount" class="swal2-input" type="number" min="0.01" step="0.01" value="${pending}">
             <label for="paymentMethod">Método de pago</label>
             <select id="paymentMethod" class="swal2-select"><option value="CASH">Efectivo</option><option value="CARD">Tarjeta</option><option value="TRANSFER">Transferencia</option></select>
             <label for="paymentReference">Referencia opcional</label>
             <input id="paymentReference" class="swal2-input">`,
      showCancelButton: true,
      confirmButtonText: 'Registrar pago',
      preConfirm: () => {
        const amount = Number((document.getElementById('paymentAmount') as HTMLInputElement).value);
        const method = (document.getElementById('paymentMethod') as HTMLSelectElement).value;
        const reference = (document.getElementById('paymentReference') as HTMLInputElement).value;
        if (!Number.isFinite(amount) || amount <= 0 || amount > pending) {
          Swal.showValidationMessage(`El pago debe estar entre 0.01 y ${pending.toFixed(2)}`);
          return undefined;
        }
        return { amount, method, reference: reference || undefined };
      }
    }).then((result) => {
      if (!result.isConfirmed || !result.value) return;
      this.sendPayment(invoice.id, this.payments.start(invoice.id, result.value));
    });
  }

  cancel(invoice: Invoice): void {
    if (!this.canOperate(invoice) || this.loading) return;
    Swal.fire({ title: `¿Cancelar ${invoice.number}?`, text: 'Solo se puede cancelar un borrador.', icon: 'warning', showCancelButton: true }).then((result) => {
      if (!result.isConfirmed) return;
      this.loading = true;
      this.invoiceService.cancel(invoice.id).subscribe({
        next: () => { this.loadInvoices(); Swal.fire('Factura cancelada', '', 'success'); },
        error: (error) => this.handleError(error)
      });
    });
  }

  statusClass(status: InvoiceStatus): string {
    return ({ DRAFT: 'bg-secondary', POSTED: 'bg-primary', PARTIALLY_PAID: 'bg-warning text-dark', PAID: 'bg-success', CANCELLED: 'bg-danger' } as Record<InvoiceStatus, string>)[status];
  }

  statusLabel(status: InvoiceStatus): string {
    return ({ DRAFT: 'Borrador', POSTED: 'Contabilizada', PARTIALLY_PAID: 'Pago parcial',
      PAID: 'Pagada', CANCELLED: 'Cancelada' } as Record<InvoiceStatus, string>)[status];
  }

  private handleError(error: unknown): void {
    this.loading = false;
    this.cdr.detectChanges();
    const detail = this.errorDetail(error);
    Swal.fire('No se pudo completar la operación', detail || 'Intenta de nuevo.', 'error');
  }

  private errorDetail(error: unknown): string | undefined {
    const response = error as { error?: { detail?: unknown } } | null;
    return typeof response?.error?.detail === 'string' ? response.error.detail : undefined;
  }
}
