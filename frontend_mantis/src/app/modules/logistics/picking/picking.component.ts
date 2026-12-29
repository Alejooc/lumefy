import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, CanDeactivateFn, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { Sale, SaleItem, SaleService } from '../../../core/services/sale.service';
import { LogisticsService } from '../logistics.service';

@Component({
    selector: 'app-picking',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, RouterModule, FormsModule],
    templateUrl: './picking.component.html'
})
export class PickingComponent implements OnInit {
    saleId: string | null = null;
    sale: Sale | null = null;
    loading = false;
    loadError = '';
    search = '';
    finishing = false;
    readonly drafts = new Map<string, number | null>();
    readonly saving = new Set<string>();
    readonly errors = new Map<string, string>();

    get physicalItems(): SaleItem[] {
        return (this.sale?.items || []).filter(item => item.product?.product_type !== 'SERVICE');
    }

    get requestedUnits(): number {
        return this.physicalItems.reduce((total, item) => total + Number(item.quantity || 0), 0);
    }

    get preparedUnits(): number {
        return this.physicalItems.reduce((total, item) => total + Math.min(Number(item.quantity_picked || 0), Number(item.quantity || 0)), 0);
    }

    get missingUnits(): number {
        return Math.max(0, this.requestedUnits - this.preparedUnits);
    }

    get canFinishPicking(): boolean {
        return !!this.sale && this.sale.status === 'PICKING' && this.missingUnits === 0 &&
            !this.finishing && !this.saving.size && !this.physicalItems.some(item => this.isChanged(item));
    }

    get visibleItems(): SaleItem[] {
        const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        const query = normalize(this.search.trim());
        return this.physicalItems.filter(item => normalize((item.product?.name || '') + ' ' + (item.product?.sku || '')).includes(query));
    }

    draft(item: SaleItem): number | null {
        return this.drafts.has(item.id || '') ? this.drafts.get(item.id || '')! : Number(item.quantity_picked || 0);
    }

    setDraft(item: SaleItem, value: number | null): void {
        if (!item.id) return;
        this.drafts.set(item.id, value);
        this.errors.delete(item.id);
    }

    isChanged(item: SaleItem): boolean {
        return this.draft(item) !== Number(item.quantity_picked || 0);
    }

    hasUnsavedChanges(): boolean {
        return this.physicalItems.some(item => this.isChanged(item));
    }

    canSave(item: SaleItem): boolean {
        const value = this.draft(item);
        return !!item.id && !this.saving.has(item.id) && this.isChanged(item) &&
            value !== null && Number.isFinite(value) && value >= 0 && value <= item.quantity;
    }

    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private saleService = inject(SaleService);
    private logisticsService = inject(LogisticsService);
    private cdr = inject(ChangeDetectorRef);

    ngOnInit() {
        this.saleId = this.route.snapshot.paramMap.get('id');
        if (this.saleId) this.loadSale();
    }

    loadSale() {
        if (!this.saleId) return;
        this.loading = true;
        this.loadError = '';
        this.saleService.getSale(this.saleId).subscribe({
            next: (data) => {
                this.sale = data;
                this.drafts.clear();
                this.errors.clear();
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.loading = false;
                this.loadError = 'No se pudo cargar la venta para preparar el pedido.';
                this.cdr.detectChanges();
            }
        });
    }

    savePickedQuantity(item: SaleItem): void {
        const id = item.id, quantity = this.draft(item);
        if (!id || quantity === null || !this.canSave(item)) return;
        this.saving.add(id);
        this.errors.delete(id);
        this.logisticsService
            .updatePickingItem({
                sale_item_id: id,
                quantity_picked: quantity
            })
            .subscribe({
                next: () => {
                    item.quantity_picked = quantity;
                    this.drafts.delete(id);
                    this.saving.delete(id);
                    this.cdr.detectChanges();
                },
                error: error => {
                    this.saving.delete(id);
                    this.errors.set(id, typeof error?.error?.detail === 'string' ? error.error.detail :
                        'No se pudo guardar la cantidad. Puedes reintentar.');
                    this.cdr.detectChanges();
                }
            });
    }

    finishPicking() {
        if (!this.saleId || !this.sale || !this.canFinishPicking) return;

        this.finishing = true;
        Swal.fire({
            title: 'Finalizar preparación',
            text: 'Todas las unidades están preparadas. ¿Pasar el pedido a empaque?',
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Sí, finalizar'
        }).then((result) => {
            if (!result.isConfirmed) { this.finishing = false; return; }
            this.saleService.updateStatus(this.saleId as string, 'PACKING').subscribe({
                next: () => {
                    this.finishing = false;
                    this.cdr.detectChanges();
                    Swal.fire('Éxito', 'Preparación finalizada', 'success').then(() => {
                        this.router.navigate(['/logistics/packing', this.saleId]);
                    });
                },
                error: () => {
                    this.finishing = false;
                    this.cdr.detectChanges();
                    Swal.fire('Error', 'No se pudo actualizar estado', 'error');
                }
            });
        });
    }
}

export const pickingCanDeactivate: CanDeactivateFn<PickingComponent> = component => {
    if (component.saving.size) return false;
    if (!component.hasUnsavedChanges()) return true;
    return Swal.fire({
        title: '¿Descartar cantidades sin guardar?',
        text: 'Las cantidades pendientes de guardar se perderán.',
        icon: 'warning', showCancelButton: true,
        confirmButtonText: 'Descartar', cancelButtonText: 'Seguir editando'
    }).then(result => result.isConfirmed);
};
