import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PermissionService } from '../../core/services/permission.service';
import { InvoicePaymentPayload, PaymentAttempt, PaymentAttempts, paymentIdentity } from '../../core/services/payment-attempts';
import { choosePaymentRecovery } from '../../core/services/payment-recovery';
import { AuthService } from '../../core/services/auth.service';
import Swal from 'sweetalert2';

import { Invoice, InvoiceService, InvoiceStatus, InvoiceType } from '../../core/services/invoice.service';
import { SkeletonComponent } from '../../theme/shared/components/skeleton/skeleton.component';
import { RequestFeedbackComponent } from '../../theme/shared/components/request-feedback/request-feedback.component';

@Component({
  selector: 'app-invoice-list',
  standalone: true,
  imports: [CommonModule, FormsModule, SkeletonComponent, RequestFeedbackComponent],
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
    @media (max-width: 767.98px) { .invoice-cards { display: block; } .invoice-table { display: none; } }
  `]
})
export class InvoiceListComponent implements OnInit {
  invoices: Invoice[] = [];
  loading = false;
  loadError = '';
  hasLoaded = false;
  loadingMore = false;
  hasMore = false;
  loadMoreError = '';
  filterType = '';
  filterStatus = '';
  sourceType: InvoiceType = 'SALE';
  sourceId = '';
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
  private readonly invoiceService = inject(InvoiceService);
  private readonly cdr = inject(ChangeDetectorRef);

  ngOnInit(): void {
    if (this.invoiceTypes.length) this.sourceType = this.invoiceTypes[0];
    if (this.invoiceTypes.length === 1) this.filterType = this.invoiceTypes[0];
    this.loadInvoices();
  }

  loadInvoices(): void {
    this.loading = true;
    this.loadingMore = false;
    this.hasMore = false;
    this.loadMoreError = '';
    this.loadError = '';
    this.invoiceService.list(
      this.filterType ? this.filterType as InvoiceType : undefined,
      this.filterStatus ? this.filterStatus as InvoiceStatus : undefined
    , 0, 100).subscribe({
      next: (invoices) => {
        this.invoices = invoices;
        this.hasMore = invoices.length === 100;
        this.hasLoaded = true;
        this.loading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.loading = false;
        this.loadError = 'No se pudieron cargar las facturas. Revisa tu conexión e inténtalo de nuevo.';
        this.cdr.detectChanges();
      }
    });
  }

  loadMoreInvoices(): void {
    if (!this.hasMore || this.loading || this.loadingMore) return;
    this.loadingMore = true;
    this.loadMoreError = '';
    this.invoiceService.list(
      this.filterType ? this.filterType as InvoiceType : undefined,
      this.filterStatus ? this.filterStatus as InvoiceStatus : undefined,
      this.invoices.length, 100
    ).subscribe({
      next: (page) => {
        this.invoices = [...this.invoices, ...page];
        this.hasMore = page.length === 100;
        this.loadingMore = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.loadingMore = false;
        this.loadMoreError = 'No se pudieron cargar más facturas. Inténtalo de nuevo.';
        this.cdr.detectChanges();
      }
    });
  }

  retryMoreInvoices(): void { this.loadMoreInvoices(); }

  createFromSource(): void {
    if (!this.sourceId.trim()) {
      Swal.fire('Falta el documento', 'Indica el ID de la venta u orden de compra.', 'warning');
      return;
    }
    const payload = this.sourceType === 'SALE'
      ? { type: 'SALE' as const, sale_id: this.sourceId.trim(), due_date: this.dueDate || undefined }
      : { type: 'PURCHASE' as const, purchase_id: this.sourceId.trim(), due_date: this.dueDate || undefined };
    this.loading = true;
    this.invoiceService.createFromSource(payload).subscribe({
      next: (invoice) => {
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
      error: (error) => this.handleError(error)
    });
  }

  pay(invoice: Invoice): void {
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
