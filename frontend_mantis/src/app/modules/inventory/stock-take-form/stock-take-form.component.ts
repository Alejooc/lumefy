import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { switchMap } from 'rxjs';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { SharedModule } from '../../../theme/shared/shared.module';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { InventoryService, StockTake, StockTakeItem } from '../inventory.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';

@Component({
    selector: 'app-stock-take-form',
    templateUrl: './stock-take-form.component.html',
    styleUrls: ['./stock-take-form.component.scss'],
    standalone: true,
    imports: [PanelTableDirective, PanelHeaderComponent, CommonModule, FormsModule, SharedModule, RequestFeedbackComponent, PanelPaginationComponent]
})
export class StockTakeFormComponent implements OnInit {
    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private inventoryService = inject(InventoryService);
    private swal = inject(SweetAlertService);
    private cdr = inject(ChangeDetectorRef);
    private permissions = inject(PermissionService);

    stockTake: StockTake | null = null;
    stockTakeId = '';
    isLoading = true;
    loadError = '';
    isSaving = false;
    searchTerm = '';
    page = 0;
    readonly pageSize = 25;
    private dirty = false;

    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    ngOnInit(): void {
        const id = this.route.snapshot.paramMap.get('id');
        if (id) { this.stockTakeId = id; this.loadStockTake(id); }
        else { this.isLoading = false; this.loadError = 'No se encontró la toma de inventario solicitada.'; }
    }

    loadStockTake(id: string) {
        this.isLoading = true;
        this.loadError = '';
        this.inventoryService.getStockTake(id).subscribe({
            next: (data) => {
                this.stockTake = data;
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.isLoading = false;
                this.loadError = 'No se pudo cargar la toma de inventario. Revisa tu conexión e inténtalo de nuevo.';
                this.cdr.detectChanges();
            }
        });
    }

    get filteredItems(): StockTakeItem[] {
        if (!this.stockTake?.items) return [];
        if (!this.searchTerm) return this.stockTake.items;
        const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
        const term = normalize(this.searchTerm);
        return this.stockTake.items.filter((item) => {
            return normalize([item.product?.name, item.product?.sku, item.variant?.name, item.variant?.sku].filter(Boolean).join(' ')).includes(term);
        });
    }

    get visibleItems(): StockTakeItem[] { return this.filteredItems.slice(this.page * this.pageSize, (this.page + 1) * this.pageSize); }
    get hasNext(): boolean { return (this.page + 1) * this.pageSize < this.filteredItems.length; }
    get invalidCounts(): boolean {
        return !!this.stockTake?.items.some(item => item.counted_qty !== null && item.counted_qty !== undefined &&
            (!Number.isFinite(Number(item.counted_qty)) || Number(item.counted_qty) < 0));
    }
    changePage(page: number): void {
        if (page < 0 || (page > this.page && !this.hasNext)) return;
        this.page = page;
    }
    hasUnsavedChanges(): boolean { return this.dirty; }

    get totalItems(): number {
        return this.stockTake?.items?.length || 0;
    }

    get countedItems(): number {
        return this.stockTake?.items?.filter((item) => item.counted_qty !== null && item.counted_qty !== undefined).length || 0;
    }

    get itemsWithDifference(): number {
        return this.stockTake?.items?.filter((item) => item.difference !== 0 && item.counted_qty !== null).length || 0;
    }

    get isInProgress(): boolean {
        return this.stockTake?.status === 'IN_PROGRESS';
    }

    saveCounts() {
        if (!this.stockTake || !this.canManageInventory || this.isSaving || this.invalidCounts || !this.isInProgress) return;
        this.isSaving = true;

        const items = this.countUpdates();

        this.inventoryService.updateStockTakeCounts(this.stockTake.id, items).subscribe({
            next: (data) => {
                this.stockTake = data;
                this.dirty = false;
                this.isSaving = false;
                this.swal.success('Guardado', 'Conteos actualizados correctamente');
                this.cdr.detectChanges();
            },
            error: (err: { error?: { detail?: string } }) => {
                this.isSaving = false;
                this.swal.error('Error', err?.error?.detail || 'Error al guardar');
            }
        });
    }

    private countUpdates() {
        return (this.stockTake?.items || []).map(item => ({
            id: item.id,
            counted_qty: item.counted_qty == null ? null : Number(item.counted_qty)
        }));
    }

    applyAdjustments() {
        if (!this.stockTake || !this.canManageInventory || this.isSaving || this.invalidCounts || !this.isInProgress) return;
        this.isSaving = true;
        this.swal
            .confirm(
                'Aplicar ajustes',
                'Se ajustarán las diferencias de los productos contados. Los productos sin contar se omitirán. Esta acción no se puede deshacer.'
            )
            .then((result) => {
                if (!result.isConfirmed || !this.stockTake) { this.isSaving = false; return; }
                const id = this.stockTake.id;
                this.inventoryService.updateStockTakeCounts(id, this.countUpdates()).pipe(
                    switchMap(() => this.inventoryService.applyStockTake(id))
                ).subscribe({
                    next: (data) => {
                        this.stockTake = data;
                        this.dirty = false;
                        this.isSaving = false;
                        this.swal.success('Aplicado', 'Los ajustes de inventario han sido aplicados exitosamente');
                        this.cdr.detectChanges();
                    },
                    error: (err: { error?: { detail?: string } }) => {
                        this.isSaving = false;
                        this.swal.error('Error', err?.error?.detail || 'Error al aplicar');
                    }
                });
            });
    }

    cancelTake() {
        if (!this.stockTake || !this.canManageInventory || this.isSaving || !this.isInProgress) return;
        this.isSaving = true;
        this.swal.confirm('Cancelar toma', 'Esto cancelara la toma de inventario sin aplicar cambios.').then((result) => {
            if (!result.isConfirmed || !this.stockTake) { this.isSaving = false; return; }
            this.inventoryService.cancelStockTake(this.stockTake.id).subscribe({
                next: () => {
                    this.isSaving = false;
                    this.dirty = false;
                    this.swal.success('Cancelada', 'Toma de inventario cancelada');
                    this.router.navigate(['/inventory/stock-take']);
                },
                error: (err: { error?: { detail?: string } }) => {
                    this.isSaving = false;
                    this.swal.error('Error', err?.error?.detail || 'Error al cancelar');
                }
            });
        });
    }

    onCountedChange(item: StockTakeItem) {
        this.dirty = true;
        if (item.counted_qty !== null && item.counted_qty !== undefined) {
            item.difference = Number(item.counted_qty) - item.system_qty;
        } else {
            item.difference = 0;
        }
    }

    goBack() {
        this.router.navigate(['/inventory/stock-take']);
    }
}
