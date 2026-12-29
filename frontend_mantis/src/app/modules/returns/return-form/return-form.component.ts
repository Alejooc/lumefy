import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { SaleService, Sale, SaleItem } from '../../../core/services/sale.service';
import { ReturnService, ReturnItemCreate, ReturnOrderCreate } from '../../../core/services/return.service';
import { AuthService } from '../../../core/services/auth.service';
import { StoredRequestAttempts } from '../../../core/services/stored-request-attempts';
import { forkJoin } from 'rxjs';
import Swal from 'src/app/theme/shared/services/panel-alert';

interface ReturnFormItem {
    saleItem: SaleItem;
    selected: boolean;
    quantity: number;
    maxQuantity: number;
}

@Component({
    selector: 'app-return-form',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule, RouterModule],
    templateUrl: './return-form.component.html',
    styles: [`
      .return-sale-results { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr)); gap: .75rem; }
      .return-sale-option { margin: 0; }
      .return-item-card { min-width: 0; }
    `]
})
export class ReturnFormComponent implements OnInit {
    sale: Sale | null = null;
    saleId = '';
    sourceSearch = '';
    sourceSales: Sale[] = [];
    sourceLoading = false;
    sourceError = '';
    private sourceRequest = 0;
    private saleRequest = 0;
    private itemsRequest = 0;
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
        } else this.loadSaleOptions();
    }

    loadSaleOptions(): void {
        const request = ++this.sourceRequest;
        this.sourceLoading = true;
        this.sourceError = '';
        const search = this.sourceSearch.trim();
        forkJoin({
            delivered: this.saleService.getSales('DELIVERED', undefined, { search }, 0, 20, true),
            completed: this.saleService.getSales('COMPLETED', undefined, { search }, 0, 20, true)
        }).subscribe({
            next: ({ delivered, completed }) => {
                if (request !== this.sourceRequest) return;
                this.sourceSales = [...delivered, ...completed]
                    .filter((candidate, index, all) => all.findIndex(item => item.id === candidate.id) === index)
                    .sort((left, right) => new Date(right.created_at).getTime() - new Date(left.created_at).getTime());
                this.sourceLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (request !== this.sourceRequest) return;
                this.sourceLoading = false;
                this.sourceSales = [];
                this.sourceError = 'No se pudieron buscar ventas entregadas o completadas. Intenta de nuevo.';
                this.cdr.detectChanges();
            }
        });
    }

    selectSaleToReturn(sale: Sale): void {
        this.saleId = sale.id;
        this.searchSale();
    }

    changeSale(): void {
        this.saleRequest++;
        this.itemsRequest++;
        this.sale = null;
        this.saleId = '';
        this.formItems = [];
        this.returnItemsLoaded = false;
        this.returnItemsLoading = false;
        this.returnItemsError = '';
        this.searchingSale = false;
        this.loadSaleOptions();
    }

    searchSale() {
        if (!this.saleId || this.saleId.length < 8) return;
        const request = ++this.saleRequest;
        const id = this.saleId;
        this.searchingSale = true;
        this.saleService.getSale(id).subscribe({
            next: (sale) => {
                if (request !== this.saleRequest) return;
                if (!['DELIVERED', 'COMPLETED'].includes(sale.status)) {
                    this.searchingSale = false;
                    this.sale = null;
                    this.sourceError = 'Solo se pueden devolver ventas entregadas o completadas.';
                    this.cdr.detectChanges();
                    return;
                }
                this.sale = sale;
                this.searchingSale = false;
                this.loadReturnableItems(sale);
            },
            error: () => {
                if (request !== this.saleRequest) return;
                this.searchingSale = false;
                this.sale = null;
                this.cdr.detectChanges();
                Swal.fire('Error', 'No se encontró la venta', 'error');
            }
        });
    }

    loadReturnableItems(sale: Sale | null = this.sale): void {
        if (!sale) return;
        const request = ++this.itemsRequest;
        this.returnItemsLoading = true;
        this.returnItemsLoaded = false;
        this.returnItemsError = '';
        this.returnService.getReturns(sale.id).subscribe({
            next: (returns) => {
                if (request !== this.itemsRequest || this.sale?.id !== sale.id) return;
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
                if (request !== this.itemsRequest || this.sale?.id !== sale.id) return;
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
        const selected = this.formItems.filter(item => item.selected);
        return selected.length > 0 && selected.every(item => Number.isFinite(Number(item.quantity)) &&
            Number(item.quantity) > 0 && Number(item.quantity) <= item.maxQuantity);
    }

    selectAll(event: Event) {
        const checked = (event.target as HTMLInputElement).checked;
        this.formItems.forEach(i => {
            i.selected = checked && i.maxQuantity > 0;
            if (i.selected) i.quantity = i.maxQuantity;
        });
    }

    submitReturn() {
        if (this.loading || !this.reason.trim() || !this.sale || !this.returnItemsLoaded || this.returnItemsLoading || this.returnItemsError || !this.hasSelectedItems) return;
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
            sale_id: saleId, reason: this.reason.trim(), notes: this.notes || undefined, items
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
