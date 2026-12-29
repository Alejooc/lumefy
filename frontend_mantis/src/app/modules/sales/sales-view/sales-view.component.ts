import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormBuilder, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { SaleService, Sale, SaleTimelineEvent } from '../../../core/services/sale.service';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { LogisticsService } from '../../logistics/logistics.service';
import { InvoiceService } from '../../../core/services/invoice.service';
import { PermissionService } from '../../../core/services/permission.service';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { AuthService } from '../../../core/services/auth.service';
import { formatCompanyDate } from '../../../core/utils/company-date';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { salesReturnUrl } from '../sales-return-url';

@Component({
    selector: 'app-sales-view',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, CommonModule, RouterModule, ReactiveFormsModule, RequestFeedbackComponent, PanelHeaderComponent],
    templateUrl: './sales-view.component.html',
    styles: [`
        .sales-view-actions { display: flex; flex-wrap: wrap; gap: .5rem; }
        .sales-view-actions > * { margin-right: 0 !important; }
        @media (max-width: 575.98px) {
            .sales-view-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
            .sales-view-actions > * { min-width: 0; }
        }
    `]
})
export class SalesViewComponent implements OnInit {
    sale: Sale | null = null;
    timeline: SaleTimelineEvent[] = [];
    loading = false;
    loadError: string | null = null;
    timelineLoading = false;
    timelineLoaded = false;
    timelineLoadError = '';
    packagesLoading = false;
    packagesLoaded = false;
    packagesLoadError = '';
    packedQuantities: { [key: string]: number } = {};

    showDeliveryModal = false;
    isSubmittingDelivery = false;
    canManageSales = false;
    deliveryForm: FormGroup;
    private deliveryModalTrigger: HTMLElement | null = null;

    private route = inject(ActivatedRoute);
    get returnTo(): string { return salesReturnUrl(this.route.snapshot.queryParamMap.get('returnTo')); }
    backToSales(): void { void this.router.navigateByUrl(this.returnTo); }
    private router = inject(Router);
    private saleService = inject(SaleService);
    private logisticsService = inject(LogisticsService);
    private invoiceService = inject(InvoiceService);
    private permissionService = inject(PermissionService);
    private cdr = inject(ChangeDetectorRef);
    private fb = inject(FormBuilder);
    private auth = inject(AuthService);
    currentSaleId = '';
    private loadGeneration = 0;

    formatSaleDate(value: string | null | undefined): string {
        return formatCompanyDate(value, this.auth.currentCompanyValue?.timezone || 'America/Bogota');
    }

    constructor() {
        this.deliveryForm = this.fb.group({
            notes: [''],
            evidence_url: ['']
        });
    }

    ngOnInit() {
        this.canManageSales = this.permissionService.hasPermission('manage_sales');
        this.route.paramMap.subscribe(params => {
            const id = params.get('id');
            if (id) this.loadSale(id);
        });
    }

    loadSale(id: string) {
        this.currentSaleId = id;
        const generation = ++this.loadGeneration;
        this.sale = null;
        this.timeline = [];
        this.timelineLoaded = false;
        this.timelineLoadError = '';
        this.packagesLoaded = false;
        this.packagesLoadError = '';
        this.packedQuantities = {};
        this.showDeliveryModal = false;
        this.isSubmittingDelivery = false;
        this.loadError = null;
        this.loading = true;
        this.saleService.getSale(id).subscribe({
            next: (data) => {
                if (generation !== this.loadGeneration || id !== this.currentSaleId) return;
                this.sale = data;
                this.loading = false;
                this.cdr.detectChanges(); // Force UI update
                this.loadTimeline(id);

                // Fetch packages if status warrants it (or always)
                if (['PICKING', 'PACKING', 'DISPATCHED', 'DELIVERED', 'COMPLETED'].includes(this.sale.status)) {
                    this.loadPackages(id);
                }
            },
            error: () => {
                if (generation !== this.loadGeneration || id !== this.currentSaleId) return;
                this.loading = false;
                this.loadError = 'No se pudo cargar la venta. Revisa tu conexión e inténtalo de nuevo.';
                this.cdr.detectChanges();
            }
        });
    }

    loadTimeline(saleId: string) {
        this.timelineLoading = true;
        this.timelineLoadError = '';
        this.saleService.getTimeline(saleId).subscribe({
            next: (events) => {
                if (saleId !== this.currentSaleId) return;
                this.timeline = events;
                this.timelineLoaded = true;
                this.timelineLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (saleId !== this.currentSaleId) return;
                this.timelineLoading = false;
                this.timelineLoadError = 'No se pudo cargar el historial de esta orden.';
                this.cdr.detectChanges();
            }
        });
    }

    async quoteStorefrontShipping() {
        if (!this.sale || !this.canManageSales || !this.sale.shipping_quote_required) return;
        const saleId = this.sale.id;

        const amountResult = await Swal.fire({
            title: 'Cotizar envío',
            text: 'Ingresa el costo confirmado con el transportador. El total del pedido se recalculará con la política de impuestos de la tienda.',
            input: 'number',
            inputValue: Math.max(0, Number(this.sale.shipping_cost) || 0),
            inputAttributes: { min: '0', max: '1000000000', step: '0.01' },
            showCancelButton: true,
            confirmButtonText: 'Continuar',
            cancelButtonText: 'Cancelar',
            inputValidator: (value) => Number.isFinite(Number(value)) && Number(value) >= 0
                ? undefined
                : 'Ingresa un valor igual o mayor a cero.'
        });
        if (!amountResult.isConfirmed) return;

        const noteResult = await Swal.fire({
            title: 'Deja trazabilidad de la cotización',
            input: 'textarea',
            inputPlaceholder: 'Proveedor y referencia del costo confirmado',
            inputAttributes: { maxlength: '2000' },
            showCancelButton: true,
            confirmButtonText: 'Guardar y generar enlace',
            cancelButtonText: 'Cancelar',
            inputValidator: (value) => typeof value === 'string' && value.trim().length >= 12
                ? undefined
                : 'Escribe una nota de al menos 12 caracteres.'
        });
        if (!noteResult.isConfirmed || typeof noteResult.value !== 'string') return;

        this.loading = true;
        this.saleService.quoteStorefrontShipping(saleId, {
            shipping_amount: Number(amountResult.value),
            note: noteResult.value.trim()
        }).subscribe({
            next: (result) => {
                if (this.currentSaleId !== saleId) return;
                if (this.currentSaleId === saleId && this.sale?.id === saleId) {
                    this.sale.shipping_cost = result.shipping;
                    this.sale.tax = result.tax;
                    this.sale.total = result.total;
                    this.sale.shipping_quote_required = false;
                    this.sale.payment_status = result.payment_status;
                }
                this.loading = false;
                if (this.currentSaleId === saleId) this.loadTimeline(result.sale_id);
                const notice = result.notification_attempted
                    ? 'Se solicitó el envío del correo al cliente. Si no lo recibe, comparte este enlace directamente.'
                    : 'No se pudo iniciar el envío por correo. Comparte este enlace directamente con el cliente.';
                void Swal.fire({
                    title: 'Cotización guardada',
                    text: `Nuevo total: ${result.currency} ${result.total.toLocaleString()}. ${notice} Vence el ${new Date(result.resume_expires_at).toLocaleString()}.`,
                    input: 'text',
                    inputValue: result.resume_url,
                    inputAttributes: { readonly: 'true', 'aria-label': 'Enlace seguro para el cliente' },
                    confirmButtonText: 'Listo'
                });
            },
            error: (err) => {
                if (this.currentSaleId !== saleId) return;
                this.loading = false;
                void Swal.fire('No se pudo cotizar el envío', err?.error?.detail || 'Inténtalo de nuevo.', 'error');
            }
        });
    }

    loadPackages(saleId: string) {
        this.packagesLoading = true;
        this.packagesLoadError = '';
        this.logisticsService.getPackages(saleId).subscribe({
            next: packages => {
                if (saleId !== this.currentSaleId) return;
                this.packedQuantities = {};
                packages.forEach(pkg => pkg.items.forEach(item => {
                    this.packedQuantities[item.sale_item_id] = (this.packedQuantities[item.sale_item_id] || 0) + item.quantity;
                }));
                this.packagesLoaded = true;
                this.packagesLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (saleId !== this.currentSaleId) return;
                this.packagesLoading = false;
                this.packagesLoadError = 'No se pudo cargar el detalle de empaque.';
                this.cdr.detectChanges();
            }
        });
    }

    updateStatus(status: 'CONFIRMED' | 'PICKING' | 'PACKING' | 'DISPATCHED' | 'DELIVERED' | 'COMPLETED' | 'CANCELLED') {
        if (!this.sale || !this.canManageSales) return;
        const saleId = this.sale.id;

        let confirmText = '';
        let buttonText = '';

        switch (status) {
            case 'CONFIRMED':
                confirmText = '¿Confirmar esta orden? Esto reservará el inventario.';
                buttonText = 'Sí, confirmar';
                break;
            case 'PICKING':
                confirmText = '¿Iniciar preparación (Picking)?';
                buttonText = 'Sí, ir a Picking';
                // Override action to navigate
                Swal.fire({
                    title: 'Iniciar Picking',
                    text: confirmText,
                    icon: 'question',
                    showCancelButton: true,
                    confirmButtonText: buttonText
                }).then((result) => {
                    if (result.isConfirmed) {
                        // Picking is started through the fulfillment task queue so it
                        // always preserves the warehouse assignment and audit trail.
                        this.router.navigate(['/logistics/picking']);
                    }
                });
                return; // Stop default execution
            case 'PACKING':
                confirmText = '¿Ir a Empaque?';
                buttonText = 'Sí, ir a Empaque';
                Swal.fire({
                    title: 'Empaque',
                    text: confirmText,
                    icon: 'question',
                    showCancelButton: true,
                    confirmButtonText: buttonText
                }).then((result) => {
                    if (result.isConfirmed) {
                        if (this.currentSaleId === saleId && this.sale?.id === saleId && this.sale.status === 'PACKING') {
                            this.router.navigate(['/logistics/packing', saleId]);
                        } else {
                            Swal.fire('Completa el picking', 'Finaliza todas las unidades preparadas desde Picking antes de empacar.', 'info');
                        }
                    }
                });
                return;
            case 'DISPATCHED':
                confirmText = '¿Marcar como despachada (Enviada)?';
                buttonText = 'Sí, despachar';
                break;
            case 'DELIVERED':
                // Removed since we use custom modal now
                return;
            case 'COMPLETED':
                // Removed since we use completeSale method now
                Swal.fire({
                    title: 'Cerrar Venta',
                    text: '¿Marcar esta venta como completada? Esta acción es definitiva.',
                    icon: 'warning',
                    showCancelButton: true,
                    confirmButtonText: 'Sí, cerrar venta',
                    cancelButtonText: 'Cancelar'
                }).then((result) => {
                    if (result.isConfirmed) {
                        this.loading = true;
                        this.saleService.completeSale(saleId).subscribe({
                            next: (updated) => {
                                if (this.currentSaleId !== saleId) return;
                                this.sale = updated;
                                this.loading = false;
                                this.cdr.detectChanges();
                                Swal.fire('Completada', 'La venta ha sido cerrada exitosamente.', 'success');
                            },
                            error: (err) => {
                                if (this.currentSaleId !== saleId) return;
                                this.loading = false;
                                this.cdr.detectChanges();
                                Swal.fire('Error', err.error?.detail || 'No se pudo completar la venta', 'error');
                            }
                        });
                    }
                });
                return;
            case 'CANCELLED':
                confirmText = '¿Cancelar esta orden? Esto liberará el inventario reservado.';
                buttonText = 'Sí, cancelar';
                break;
        }

        Swal.fire({
            title: '¿Estás seguro?',
            text: confirmText,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: buttonText,
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.loading = true;
                this.saleService.updateStatus(saleId, status).subscribe({
                    next: (updated) => {
                        if (this.currentSaleId !== saleId) return;
                        this.sale = updated;
                        this.loading = false;
                        this.loadTimeline(this.sale.id);
                        this.cdr.detectChanges();
                        Swal.fire('Actualizado', 'El estado ha sido actualizado.', 'success');
                    },
                    error: (err) => {
                        if (this.currentSaleId !== saleId) return;
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Error', 'No se pudo actualizar el estado: ' + (err.error?.detail || err.message), 'error');
                    }
                });
            }
        });
    }

    getStatusClass(status: string): string {
        switch (status) {
            case 'QUOTE': return 'badge bg-secondary';
            case 'DRAFT': return 'badge bg-light text-dark';
            case 'CONFIRMED': return 'badge bg-warning text-dark';
            case 'PICKING': return 'badge bg-info text-dark';
            case 'PACKING': return 'badge bg-info text-white';
            case 'DISPATCHED': return 'badge bg-primary text-white';
            case 'DELIVERED': return 'badge bg-success';
            case 'COMPLETED': return 'badge bg-success';
            case 'CANCELLED': return 'badge bg-danger';
            default: return 'badge bg-secondary';
        }
    }

    getTimelineTitle(title: string): string {
        return title === 'Picking iniciado' ? 'Preparación iniciada' : title;
    }

    getTimelineDescription(description: string): string {
        const labels: Record<string, string> = {
            DRAFT: 'Borrador', CONFIRMED: 'Confirmada', PICKING: 'En preparación',
            PACKING: 'Empacada', DISPATCHED: 'Despachada', DELIVERED: 'Entregada',
            COMPLETED: 'Completada', CANCELLED: 'Cancelada'
        };
        return description.replace(/\b(DRAFT|CONFIRMED|PICKING|PACKING|DISPATCHED|DELIVERED|COMPLETED|CANCELLED)\b/g,
            status => labels[status] || status);
    }

    getPaymentStatusLabel(status?: string): string {
        switch ((status || '').toLowerCase()) {
            case 'approved':
            case 'approved_partial': return 'Pago aprobado';
            case 'pending': return 'Pago pendiente';
            case 'quoted': return 'Envío cotizado · pago pendiente';
            case 'declined': return 'Pago rechazado';
            case 'cancelled':
            case 'voided': return 'Pago cancelado';
            case 'expired': return 'Pago expirado';
            case 'error': return 'Error de pago';
            case 'approved_stock_unavailable': return 'Pago aprobado · revisar stock';
            default: return status || 'Sin pago registrado';
        }
    }

    getStatusLabel(status: string): string {
        switch (status) {
            case 'QUOTE': return 'Cotización';
            case 'DRAFT': return 'Borrador';
            case 'CONFIRMED': return 'Confirmada';
            case 'PICKING': return 'En preparación';
            case 'PACKING': return 'Empacando';
            case 'DISPATCHED': return 'Despachada';
            case 'DELIVERED': return 'Entregada';
            case 'COMPLETED': return 'Completada';
            case 'CANCELLED': return 'Cancelada';
            default: return status;
        }
    }

    getPaymentStatusClass(status?: string): string {
        const normalized = (status || '').toLowerCase();
        if (['approved', 'approved_partial'].includes(normalized)) return 'badge bg-success';
        if (['declined', 'cancelled', 'voided', 'expired', 'error'].includes(normalized)) return 'badge bg-danger';
        if (normalized === 'approved_stock_unavailable') return 'badge bg-warning text-dark';
        return 'badge bg-warning text-dark';
    }

    getPaymentProviderLabel(provider?: string): string {
        switch ((provider || '').toLowerCase()) {
            case 'cod': return 'Contraentrega';
            case 'wompi': return 'Wompi';
            default: return provider || 'No especificado';
        }
    }

    getTimelineIcon(event: SaleTimelineEvent): string {
        const type = event.event_type.toUpperCase();
        if (type.includes('PAYMENT') || type.includes('WEBHOOK')) return 'ti ti-credit-card';
        if (type.includes('INVENTORY')) return 'ti ti-package';
        if (type.includes('STATUS')) return 'ti ti-refresh';
        if (type.includes('CREATED')) return 'ti ti-shopping-cart';
        return 'ti ti-activity';
    }

    getTimelineTone(event: SaleTimelineEvent): string {
        switch (event.status) {
            case 'success': return 'text-success bg-light-success';
            case 'warning': return 'text-warning bg-light-warning';
            case 'pending': return 'text-warning bg-light-warning';
            default: return 'text-primary bg-light-primary';
        }
    }

    createInvoice() {
        if (!this.sale || !this.canManageSales) return;
        const saleId = this.sale.id;
        this.loading = true;
        this.invoiceService.createFromSource({ type: 'SALE', sale_id: saleId }).subscribe({
            next: (invoice) => {
                if (this.currentSaleId !== saleId) return;
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Factura creada', `${invoice.number} quedó lista para contabilizar.`, 'success')
                    .then(() => {
                        if (this.currentSaleId === saleId) this.router.navigate(['/invoices']);
                    });
            },
            error: (error) => {
                if (this.currentSaleId !== saleId) return;
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('No se pudo crear la factura', error?.error?.detail || 'Intenta de nuevo.', 'error');
            }
        });
    }

    // --- Delivery Modal Flow ---

    openDeliveryModal(event?: Event) {
        if (!this.canManageSales) return;
        this.deliveryForm.reset();
        this.deliveryModalTrigger = event?.currentTarget instanceof HTMLElement ? event.currentTarget : null;
        this.showDeliveryModal = true;
        this.cdr.detectChanges();
        setTimeout(() => requestAnimationFrame(() => document.getElementById('delivery-notes')?.focus()), 0);
    }

    closeDeliveryModal() {
        this.showDeliveryModal = false;
        this.cdr.detectChanges();
        requestAnimationFrame(() => this.deliveryModalTrigger?.focus());
    }

    onDeliveryModalKeydown(event: KeyboardEvent): void {
        const dialog = event.currentTarget as HTMLElement;
        if (event.key === 'Escape') {
            event.preventDefault();
            this.closeDeliveryModal();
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

    confirmDelivery() {
        if (!this.sale || !this.canManageSales || this.isSubmittingDelivery || this.deliveryForm.invalid) return;
        const saleId = this.sale.id;

        this.isSubmittingDelivery = true;
        const formValue = this.deliveryForm.value;
        const payload = {
            notes: formValue.notes || null,
            evidence_url: formValue.evidence_url || null
        };

        this.saleService.confirmDelivery(saleId, payload).subscribe({
            next: (updated) => {
                if (this.currentSaleId !== saleId) return;
                this.sale = updated;
                this.isSubmittingDelivery = false;
                this.loadTimeline(this.sale.id);
                this.closeDeliveryModal();
                Swal.fire('Entregado', 'La entrega ha sido confirmada exitosamente.', 'success');
                this.cdr.detectChanges();
            },
            error: (err) => {
                if (this.currentSaleId !== saleId) return;
                this.isSubmittingDelivery = false;
                this.cdr.detectChanges();
                Swal.fire('Error', err.error?.detail || 'No se pudo confirmar la entrega', 'error');
            }
        });
    }

    // --- Completion Flow ---

    completeSale() {
        if (!this.sale || !this.canManageSales) return;
        const saleId = this.sale.id;

        Swal.fire({
            title: 'Cerrar Venta',
            text: '¿Marcar esta venta como completada? Esta acción es definitiva.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, cerrar venta',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.loading = true;
                this.saleService.completeSale(saleId).subscribe({
                    next: (updated) => {
                        if (this.currentSaleId !== saleId) return;
                        this.sale = updated;
                        this.loading = false;
                        this.loadTimeline(this.sale.id);
                        this.cdr.detectChanges();
                        Swal.fire('Completada', 'La venta ha sido cerrada exitosamente.', 'success');
                    },
                    error: (err) => {
                        if (this.currentSaleId !== saleId) return;
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Error', err.error?.detail || 'No se pudo completar la venta', 'error');
                    }
                });
            }
        });
    }
}
