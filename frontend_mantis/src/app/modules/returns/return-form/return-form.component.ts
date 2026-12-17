import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { SaleService, Sale, SaleItem } from '../../../core/services/sale.service';
import { ReturnService, ReturnItemCreate, ReturnOrderCreate } from '../../../core/services/return.service';
import { AuthService } from '../../../core/services/auth.service';
import { StoredRequestAttempts } from '../../../core/services/stored-request-attempts';
import Swal from 'sweetalert2';

interface ReturnFormItem {
    saleItem: SaleItem;
    selected: boolean;
    quantity: number;
    maxQuantity: number;
}

@Component({
    selector: 'app-return-form',
    standalone: true,
    imports: [CommonModule, FormsModule, RouterModule],
    templateUrl: './return-form.component.html'
})
export class ReturnFormComponent implements OnInit {
    sale: Sale | null = null;
    saleId = '';
    reason = '';
    notes = '';
    formItems: ReturnFormItem[] = [];
    loading = false;
    searchingSale = false;
    returnItemsLoading = false;
    returnItemsLoaded = false;
    returnItemsError = '';

    private saleService = inject(SaleService);
    private returnService = inject(ReturnService);
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private cdr = inject(ChangeDetectorRef);
    private auth = inject(AuthService);
    private readonly attempts = new StoredRequestAttempts<ReturnOrderCreate>('sales', 'return');
    get pendingReturn(): boolean { return !!this.sale && !!this.attempts.get(this.sale.id); }

    ngOnInit() {
        const saleIdParam = this.route.snapshot.queryParamMap.get('sale_id');
        if (saleIdParam) {
            this.saleId = saleIdParam;
            this.searchSale();
        }
    }

    searchSale() {
        if (!this.saleId || this.saleId.length < 8) return;
        this.searchingSale = true;
        this.saleService.getSale(this.saleId).subscribe({
            next: (sale) => {
                this.sale = sale;
                this.searchingSale = false;
                this.loadReturnableItems(sale);
            },
            error: () => {
                this.searchingSale = false;
                this.sale = null;
                this.cdr.detectChanges();
                Swal.fire('Error', 'No se encontró la venta', 'error');
            }
        });
    }

    loadReturnableItems(sale: Sale | null = this.sale): void {
        if (!sale) return;
        this.returnItemsLoading = true;
        this.returnItemsLoaded = false;
        this.returnItemsError = '';
        this.returnService.getReturns(sale.id).subscribe({
            next: (returns) => {
                const alreadyRequested = new Map<string, number>();
                for (const existing of returns.filter((entry) => entry.status === 'PENDING' || entry.status === 'APPROVED')) {
                    for (const item of existing.items || []) {
                        alreadyRequested.set(item.sale_item_id, (alreadyRequested.get(item.sale_item_id) || 0) + Number(item.quantity_returned || 0));
                    }
                }
                this.formItems = (sale.items || []).map(item => {
                    const remaining = Math.max(0, Number(item.quantity || 0) - (alreadyRequested.get(item.id || '') || 0));
                    return { saleItem: item, selected: false, quantity: remaining, maxQuantity: remaining };
                });
                this.returnItemsLoading = false;
                this.returnItemsLoaded = true;
                this.cdr.detectChanges();
            },
            error: () => {
                this.returnItemsLoading = false;
                this.returnItemsError = 'No se pudo confirmar cuánto producto sigue disponible para devolución.';
                this.cdr.detectChanges();
            }
        });
    }

    get totalRefund(): number {
        return this.formItems
            .filter(i => i.selected)
            .reduce((sum, i) => sum + (i.quantity * this.unitRefund(i.saleItem)), 0);
    }

    unitRefund(item: SaleItem): number {
        return Number(item.total || 0) / Number(item.quantity || 1);
    }

    saleStatusLabel(status: string): string {
        const labels: Record<string, string> = {
            QUOTE: 'Cotización', DRAFT: 'Borrador', CONFIRMED: 'Confirmada',
            PICKING: 'En preparación', PACKING: 'Empacada', DISPATCHED: 'Despachada',
            DELIVERED: 'Entregada', COMPLETED: 'Completada', CANCELLED: 'Cancelada'
        };
        return labels[status] || status;
    }

    get hasSelectedItems(): boolean {
        return this.formItems.some(i => i.selected && i.quantity > 0);
    }

    selectAll(event: Event) {
        const checked = (event.target as HTMLInputElement).checked;
        this.formItems.forEach(i => {
            i.selected = checked;
            if (checked) i.quantity = i.maxQuantity;
        });
    }

    submitReturn() {
        if (!this.sale || !this.returnItemsLoaded || this.returnItemsLoading || this.returnItemsError || !this.hasSelectedItems) return;
        const saleId = this.sale.id;
        if (this.attempts.get(saleId)) {
            Swal.fire('Devolución pendiente', 'Recupera el intento anterior antes de crear otra devolución.', 'warning');
            return;
        }

        const items: ReturnItemCreate[] = this.formItems
            .filter(i => i.selected && i.quantity > 0)
            .map(i => ({
                sale_item_id: i.saleItem.id!,
                quantity: i.quantity,
            }));

        const payload: ReturnOrderCreate = {
            sale_id: saleId, reason: this.reason || undefined, notes: this.notes || undefined, items
        };
        Swal.fire({
            title: 'Crear Devolución',
            text: `Se creará una devolución por ${this.formatCurrency(this.totalRefund)}. ¿Continuar?`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Crear Devolución',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.attempts.start(saleId, payload);
                this.retryReturn(saleId);
            }
        });
    }

    retryReturn(saleId: string): void {
        const attempt = this.attempts.get(saleId);
        if (!attempt || this.loading) return;
        this.loading = true;
        this.returnService.createReturn(attempt.payload, attempt.key).subscribe({
            next: () => {
                this.attempts.confirmed(saleId);
                this.loading = false;
                Swal.fire('Creada', 'La devolución fue creada exitosamente.', 'success');
                this.router.navigate(['/returns']);
            },
            error: (err) => {
                if ([400, 404, 422].includes(err.status)) this.attempts.confirmed(saleId);
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Error', err.error?.detail || 'No se pudo confirmar la devolución. Puedes recuperar el intento.', 'error');
            }
        });
    }

    discardReturn(saleId: string): void {
        if (this.loading) return;
        Swal.fire({
            title: '¿Descartar el intento guardado?',
            text: 'Revisa las devoluciones de la venta. El intento anterior pudo registrarse.',
            icon: 'warning', showCancelButton: true,
            confirmButtonText: 'Ya revisé las devoluciones', cancelButtonText: 'Cancelar'
        }).then(result => {
            if (result.isConfirmed) {
                this.attempts.confirmed(saleId);
                if (this.sale?.id === saleId) this.loadReturnableItems(this.sale);
            }
        });
    }

    formatCurrency(value: number): string {
        const currency = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';
        return new Intl.NumberFormat('es-CO', { style: 'currency', currency, minimumFractionDigits: 0 }).format(value);
    }
}
