import { Component, OnInit, OnDestroy, ChangeDetectorRef, inject } from '@angular/core';
import { InventoryService, InventoryItem, InventoryValuation, InventoryWarehouse, ReplenishmentSuggestion } from '../inventory.service';
import { ApiService } from '../../../core/services/api.service';
import { ExportService } from '../../../core/services/export.service';
import { Branch } from 'src/app/core/services/branch.service';
import { availableInventoryQuantity, inventoryStockBadgeClass } from './inventory-stock.utils';
import { PermissionService } from '../../../core/services/permission.service';
import { AuthService } from '../../../core/services/auth.service';

@Component({
    selector: 'app-inventory-list',
    standalone: false,
    templateUrl: './inventory-list.component.html',
    styleUrls: ['./inventory-list.component.scss']
})
export class InventoryListComponent implements OnInit, OnDestroy {
    private inventoryService = inject(InventoryService);
    private api = inject(ApiService);
    private cdr = inject(ChangeDetectorRef);
    private exportService = inject(ExportService);
    private permissions = inject(PermissionService);
    private auth = inject(AuthService);
    readonly currencyCode = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';

    inventoryItems: InventoryItem[] = [];
    readonly list = { query: '', page: 0, pageSize: 50, rows: [] as InventoryItem[], count: 0, hasNext: false };
    private searchTimer?: ReturnType<typeof setTimeout>;
    replenishmentSuggestions: ReplenishmentSuggestion[] = [];
    valuation: InventoryValuation | null = null;
    branches: Branch[] = [];
    warehouses: InventoryWarehouse[] = [];
    selectedBranchId: string = '';
    selectedWarehouseId: string = '';
    isLoading = false;
    inventoryError: string | null = null;
    valuationError = false;
    replenishmentError = false;
    branchesError = false;
    warehousesError = false;
    private inventoryRequest = 0;
    private valuationRequest = 0;
    private replenishmentRequest = 0;

    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    ngOnInit(): void {
        this.loadBranches();
        this.loadWarehouses();
        this.loadInventory();
    }

    loadBranches() {
        this.api.get<Branch[]>('/branches').subscribe({
            next: (data) => {
                this.branches = data;
                this.branchesError = false;
                this.cdr.detectChanges();
            },
            error: (error: unknown) => { console.error('Error loading branches', error); this.branchesError = true; this.cdr.detectChanges(); }
        });
    }

    onBranchChange() {
        if (!this.availableWarehouses.some((warehouse) => warehouse.id === this.selectedWarehouseId)) {
            this.selectedWarehouseId = '';
        }
        this.loadInventory();
    }

    onWarehouseChange() {
        this.loadInventory();
    }

    loadWarehouses() {
        this.api.get<InventoryWarehouse[]>('/warehouses/').subscribe({
            next: (data) => {
                this.warehouses = data;
                this.warehousesError = false;
                this.cdr.detectChanges();
            },
            error: (error: unknown) => { console.error('Error loading warehouses', error); this.warehousesError = true; this.cdr.detectChanges(); }
        });
    }

    ngOnDestroy(): void { clearTimeout(this.searchTimer); this.inventoryRequest++; }

    searchInventory(value: string): void {
        this.list.query = value;
        this.list.page = 0;
        this.inventoryRequest++;
        clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => this.loadInventory(false), 300);
    }

    changeInventoryPage(page: number): void {
        if (this.isLoading || page < 0 || (page > this.list.page && !this.list.hasNext)) return;
        this.list.page = page;
        this.loadInventory(false);
    }

    loadInventory(reset = true) {
        clearTimeout(this.searchTimer);
        if (reset) this.list.page = 0;
        const request = ++this.inventoryRequest;
        const branchId = this.selectedBranchId || undefined;
        const warehouseId = this.selectedWarehouseId || undefined;
        this.inventoryError = null;
        this.inventoryItems = [];
        this.list.rows = [];
        this.list.count = 0;
        this.list.hasNext = false;
        this.isLoading = true;
        this.inventoryService.getInventory(
            branchId,
            undefined,
            warehouseId,
            true, this.list.query, this.list.page * this.list.pageSize, this.list.pageSize + 1
        ).subscribe({
            next: (data) => {
                if (request !== this.inventoryRequest) return;
                this.inventoryItems = data;
                if (!data.length && this.list.page > 0) { this.list.page--; this.loadInventory(false); return; }
                this.list.hasNext = data.length > this.list.pageSize;
                this.list.rows = data.slice(0, this.list.pageSize);
                this.list.count = this.list.rows.length;
                this.isLoading = false;
                this.inventoryError = null;
                this.cdr.detectChanges();
            },
            error: (err) => {
                if (request !== this.inventoryRequest) return;
                console.error('Error loading inventory', err);
                this.inventoryError = 'No se pudo cargar el inventario. Revisa la conexión e inténtalo de nuevo.';
                this.isLoading = false;
                this.cdr.detectChanges();
            }
        });
        this.loadReplenishmentSuggestions();
        this.loadValuation();
    }

    loadValuation() {
        const request = ++this.valuationRequest;
        const branchId = this.selectedBranchId || undefined;
        const warehouseId = this.selectedWarehouseId || undefined;
        this.valuation = null;
        this.valuationError = false;
        this.inventoryService.getValuation(branchId, warehouseId).subscribe({
            next: (data) => {
                if (request !== this.valuationRequest) return;
                this.valuation = data;
                this.valuationError = false;
                this.cdr.detectChanges();
            },
            error: (error: unknown) => { if (request === this.valuationRequest) { console.error('Error loading inventory valuation', error); this.valuationError = true; this.cdr.detectChanges(); } }
        });
    }

    loadReplenishmentSuggestions() {
        const request = ++this.replenishmentRequest;
        const branchId = this.selectedBranchId || undefined;
        const warehouseId = this.selectedWarehouseId || undefined;
        this.replenishmentSuggestions = [];
        this.replenishmentError = false;
        this.inventoryService.getReplenishmentSuggestions(branchId, warehouseId).subscribe({
            next: (data) => {
                if (request !== this.replenishmentRequest) return;
                this.replenishmentSuggestions = data;
                this.replenishmentError = false;
                this.cdr.detectChanges();
            },
            error: (error: unknown) => { if (request === this.replenishmentRequest) { console.error('Error loading replenishment suggestions', error); this.replenishmentError = true; this.cdr.detectChanges(); } }
        });
    }

    exportData(format: 'excel' | 'csv') {
        const params: Record<string, string> = {};
        if (this.selectedBranchId) params['branch_id'] = this.selectedBranchId;
        if (this.selectedWarehouseId) params['warehouse_id'] = this.selectedWarehouseId;
        if (this.list.query.trim()) params['search'] = this.list.query.trim();
        this.exportService.download('/inventory/export', format, params);
    }

    get availableWarehouses(): InventoryWarehouse[] {
        return this.selectedBranchId
            ? this.warehouses.filter((warehouse) => warehouse.branch_id === this.selectedBranchId)
            : this.warehouses;
    }

    availableQuantity(item: InventoryItem): number {
        return availableInventoryQuantity(item);
    }

    stockBadgeClass(item: InventoryItem): string {
        return inventoryStockBadgeClass(item);
    }
}
