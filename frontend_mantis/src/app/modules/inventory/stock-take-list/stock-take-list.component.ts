import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { Branch } from '../../../core/services/branch.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { InventoryService, StockTake, InventoryWarehouse } from '../inventory.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { FormsModule } from '@angular/forms';

@Component({
    selector: 'app-stock-take-list',
    templateUrl: './stock-take-list.component.html',
    styleUrls: ['./stock-take-list.component.scss'],
    standalone: true,
    imports: [PanelTableDirective, PanelHeaderComponent, CommonModule, SharedModule, RequestFeedbackComponent, PanelPaginationComponent, FormsModule]
})
export class StockTakeListComponent implements OnInit {
    private api = inject(ApiService);
    private inventoryService = inject(InventoryService);
    private swal = inject(SweetAlertService);
    private router = inject(Router);
    private cdr = inject(ChangeDetectorRef);
    private permissions = inject(PermissionService);

    stockTakes: StockTake[] = [];
    branches: Branch[] = [];
    selectedBranch = '';
    warehouses: InventoryWarehouse[] = [];
    selectedWarehouse = '';
    warehousesError = false;
    isLoading = false;
    loadError = false;
    branchesError = false;
    search = '';
    status: StockTake['status'] | '' = '';
    page = 0;
    readonly pageSize = 25;
    hasNext = false;
    creating = false;
    private requestId = 0;

    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    ngOnInit(): void {
        this.loadStockTakes();
        if (this.canManageInventory) { this.loadBranches(); this.loadWarehouses(); }
    }

    loadStockTakes() {
        const request = ++this.requestId;
        this.isLoading = true;
        this.loadError = false;
        this.inventoryService.getStockTakes(this.search, this.status || undefined, this.page * this.pageSize, this.pageSize + 1).subscribe({
            next: (data) => {
                if (request !== this.requestId) return;
                if (!data.length && this.page > 0) { this.page--; this.loadStockTakes(); return; }
                this.hasNext = data.length > this.pageSize;
                this.stockTakes = data.slice(0, this.pageSize);
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (request !== this.requestId) return;
                this.isLoading = false;
                this.loadError = true;
                this.cdr.detectChanges();
            }
        });
    }

    searchTakes(): void { this.page = 0; this.loadStockTakes(); }

    changePage(page: number): void {
        if (this.isLoading || page < 0 || (page > this.page && !this.hasNext)) return;
        this.page = page;
        this.loadStockTakes();
    }

    loadBranches() {
        this.branchesError = false;
        this.api.get<Branch[]>('/branches').subscribe({
            next: (data) => {
                this.branches = data;
                if (data.length === 1) {
                    this.selectedBranch = data[0].id;
                }
                this.selectBranch(this.selectedBranch);
                this.branchesError = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.branchesError = true;
                this.cdr.detectChanges();
            }
        });
    }

    get branchWarehouses(): InventoryWarehouse[] {
        return this.warehouses.filter(warehouse => warehouse.branch_id === this.selectedBranch);
    }

    selectBranch(id: string) {
        this.selectedBranch = id;
        const available = this.branchWarehouses;
        if (!available.some(warehouse => warehouse.id === this.selectedWarehouse)) {
            this.selectedWarehouse = (available.find(warehouse => warehouse.is_default) || (available.length === 1 ? available[0] : undefined))?.id || '';
        }
    }

    loadWarehouses() {
        this.warehousesError = false;
        this.warehouses = [];
        this.selectedWarehouse = '';
        this.api.get<InventoryWarehouse[]>('/warehouses/').subscribe({
            next: data => {
                this.warehouses = data;
                this.selectBranch(this.selectedBranch);
                this.cdr.detectChanges();
            },
            error: () => {
                this.warehousesError = true;
                this.cdr.detectChanges();
            }
        });
    }

    createNew() {
        if (!this.canManageInventory || this.creating) return;
        if (!this.selectedBranch) {
            this.swal.error('Error', 'Seleccione una sucursal');
            return;
        }
        if (!this.branchWarehouses.some(warehouse => warehouse.id === this.selectedWarehouse)) {
            this.swal.error('Error', 'Seleccione una bodega de la sucursal');
            return;
        }
        this.creating = true;
        this.inventoryService.createStockTake({ branch_id: this.selectedBranch, warehouse_id: this.selectedWarehouse }).subscribe({
            next: (result) => {
                this.creating = false;
                this.swal.success('Creada', 'Toma de inventario iniciada');
                this.router.navigate(['/inventory/stock-take', result.id]);
            },
            error: (err: { error?: { detail?: string } }) => {
                this.creating = false;
                this.swal.error('Error', err?.error?.detail || 'No se pudo crear la toma');
            }
        });
    }

    viewDetail(id: string) {
        this.router.navigate(['/inventory/stock-take', id]);
    }

    getStatusLabel(status: string): string {
        const labels: Record<string, string> = {
            IN_PROGRESS: 'En Progreso',
            COMPLETED: 'Completada',
            CANCELLED: 'Cancelada'
        };
        return labels[status] || status;
    }

    getStatusClass(status: string): string {
        const classes: Record<string, string> = {
            IN_PROGRESS: 'bg-warning',
            COMPLETED: 'bg-success',
            CANCELLED: 'bg-danger'
        };
        return classes[status] || 'bg-secondary';
    }
}
