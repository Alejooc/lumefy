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

@Component({
    selector: 'app-stock-take-form',
    templateUrl: './stock-take-form.component.html',
    styleUrls: ['./stock-take-form.component.scss'],
    standalone: true,
    imports: [CommonModule, FormsModule, SharedModule, RequestFeedbackComponent]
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
        const term = this.searchTerm.toLowerCase();
        return this.stockTake.items.filter((item) => {
            const name = item.product?.name?.toLowerCase() || '';
            const sku = item.product?.sku?.toLowerCase() || '';
            return name.includes(term) || sku.includes(term);
        });
    }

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
        if (!this.stockTake || !this.canManageInventory) return;
        this.isSaving = true;

        const items = this.countUpdates();

        this.inventoryService.updateStockTakeCounts(this.stockTake.id, items).subscribe({
            next: (data) => {
                this.stockTake = data;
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
        if (!this.stockTake || !this.canManageInventory) return;
        this.swal
            .confirm(
                'Aplicar ajustes',
                'Esto generara movimientos de ajuste (ADJ) para todas las diferencias. Esta accion no se puede deshacer.'
            )
            .then((result) => {
                if (!result.isConfirmed || !this.stockTake) return;
                this.isSaving = true;
                const id = this.stockTake.id;
                this.inventoryService.updateStockTakeCounts(id, this.countUpdates()).pipe(
                    switchMap(() => this.inventoryService.applyStockTake(id))
                ).subscribe({
                    next: (data) => {
                        this.stockTake = data;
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
        if (!this.stockTake || !this.canManageInventory) return;
        this.swal.confirm('Cancelar toma', 'Esto cancelara la toma de inventario sin aplicar cambios.').then((result) => {
            if (!result.isConfirmed || !this.stockTake) return;
            this.inventoryService.cancelStockTake(this.stockTake.id).subscribe({
                next: () => {
                    this.swal.success('Cancelada', 'Toma de inventario cancelada');
                    this.router.navigate(['/inventory/stock-take']);
                },
                error: (err: { error?: { detail?: string } }) => {
                    this.swal.error('Error', err?.error?.detail || 'Error al cancelar');
                }
            });
        });
    }

    onCountedChange(item: StockTakeItem) {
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
