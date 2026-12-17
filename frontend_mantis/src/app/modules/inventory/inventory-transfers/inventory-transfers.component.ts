import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { Branch } from '../../../core/services/branch.service';
import { InventoryItem, InventoryService, InventoryTransfer, InventoryWarehouse } from '../inventory.service';
import { PermissionService } from '../../../core/services/permission.service';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';

@Component({
  selector: 'app-inventory-transfers',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, RequestFeedbackComponent],
  templateUrl: './inventory-transfers.component.html'
})
export class InventoryTransfersComponent implements OnInit {
  private readonly api = inject(ApiService);
  private readonly inventory = inject(InventoryService);
  private readonly permissions = inject(PermissionService);
  branches: Branch[] = [];
  warehouses: InventoryWarehouse[] = [];
  stock: InventoryItem[] = [];
  transfers: InventoryTransfer[] = [];
  sourceBranchId = '';
  sourceWarehouseId = '';
  destinationBranchId = '';
  destinationWarehouseId = '';
  stockItemId = '';
  quantity: number | null = null;
  notes = '';
  receiveQty: Record<string, number> = {};
  saving = false;
  error = '';
  loadErrors: Partial<Record<'branches' | 'warehouses' | 'stock' | 'transfers', string>> = {};
  loading = { branches: false, warehouses: false, stock: false, transfers: false };
  loaded = { branches: false, warehouses: false, stock: false, transfers: false };
  busyActions: Record<string, boolean> = {};
  private stockRequestId = 0;
  private transfersRequestId = 0;

  get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

  ngOnInit(): void {
    this.loadBranches();
    this.loadWarehouses();
    this.refreshTransfers();
  }

  loadBranches(): void {
    this.loading.branches = true; delete this.loadErrors.branches;
    this.api.get<Branch[]>('/branches').subscribe({
      next: rows => { this.branches = rows; this.loaded.branches = true; this.loading.branches = false; },
      error: () => { this.loading.branches = false; this.loadErrors.branches = 'No se pudieron cargar las sucursales.'; }
    });
  }

  loadWarehouses(): void {
    this.loading.warehouses = true; delete this.loadErrors.warehouses;
    this.api.get<InventoryWarehouse[]>('/warehouses/').subscribe({
      next: rows => { this.warehouses = rows; this.loaded.warehouses = true; this.loading.warehouses = false; },
      error: () => { this.loading.warehouses = false; this.loadErrors.warehouses = 'No se pudieron cargar las bodegas.'; }
    });
  }

  get sourceWarehouses(): InventoryWarehouse[] { return this.warehouses.filter((w) => w.branch_id === this.sourceBranchId); }
  get destinationWarehouses(): InventoryWarehouse[] { return this.warehouses.filter((w) => w.branch_id === this.destinationBranchId); }
  get sourceStock(): InventoryItem[] { return this.stock.filter((item) => (item.quantity - item.reserved_quantity) > 0); }
  get availableSelectedQuantity(): number { const item = this.stock.find((row) => row.id === this.stockItemId); return item ? Math.max(0, item.quantity - item.reserved_quantity) : 0; }
  get canCreateDraft(): boolean {
    return this.canManageInventory && !this.saving && this.loaded.branches && this.loaded.warehouses && this.loaded.stock &&
      !this.loadErrors.branches && !this.loadErrors.warehouses && !this.loadErrors.stock &&
      !!this.sourceWarehouseId && !!this.destinationWarehouseId && this.sourceWarehouseId !== this.destinationWarehouseId &&
      !!this.stockItemId && !!this.quantity && this.quantity > 0 && this.quantity <= this.availableSelectedQuantity;
  }

  warehouseLabel(warehouseId: string, warehouseName?: string | null, branchId?: string, branchName?: string | null): string {
    const warehouse = warehouseName || this.warehouses.find((row) => row.id === warehouseId)?.name;
    const branch = branchName || this.branches.find((row) => row.id === branchId)?.name;
    return [warehouse, branch].filter(Boolean).join(' · ') || 'Bodega sin nombre disponible';
  }

  statusLabel(status: InventoryTransfer['status']): string {
    const labels: Record<InventoryTransfer['status'], string> = {
      draft: 'Borrador',
      in_transit: 'En tránsito',
      partially_received: 'Recepción parcial',
      received: 'Recibido',
      cancelled: 'Cancelado'
    };
    return labels[status];
  }

  sourceChanged(): void {
    this.stockRequestId += 1;
    this.sourceWarehouseId = '';
    this.stock = [];
    this.stockItemId = '';
    this.loaded.stock = false;
    this.loading.stock = false;
    delete this.loadErrors.stock;
  }

  loadStock(): void {
    const requestId = ++this.stockRequestId;
    this.stockItemId = '';
    delete this.loadErrors.stock;
    this.stock = [];
    this.loaded.stock = false;
    if (!this.sourceWarehouseId) { this.loading.stock = false; return; }
    this.loading.stock = true;
    this.inventory.getInventory(this.sourceBranchId, undefined, this.sourceWarehouseId).subscribe({
      next: (rows) => { if (requestId !== this.stockRequestId) return; this.stock = rows; this.loaded.stock = true; this.loading.stock = false; },
      error: () => { if (requestId !== this.stockRequestId) return; this.loading.stock = false; this.loadErrors.stock = 'No se pudo cargar el inventario de origen.'; }
    });
  }

  refreshTransfers(): void {
    const requestId = ++this.transfersRequestId;
    this.loading.transfers = true; delete this.loadErrors.transfers;
    this.inventory.getTransfers().subscribe({
      next: (rows) => { if (requestId !== this.transfersRequestId) return; this.transfers = rows; this.loaded.transfers = true; this.loading.transfers = false; },
      error: () => { if (requestId !== this.transfersRequestId) return; this.loading.transfers = false; this.loadErrors.transfers = 'No se pudieron cargar los traslados.'; }
    });
  }

  createDraft(): void {
    if (!this.canCreateDraft) return;
    const item = this.stock.find((row) => row.id === this.stockItemId);
    if (!item || !this.quantity || this.quantity <= 0) return;
    this.saving = true;
    this.error = '';
    this.inventory.createTransfer({
      source_branch_id: this.sourceBranchId, source_warehouse_id: this.sourceWarehouseId,
      destination_branch_id: this.destinationBranchId, destination_warehouse_id: this.destinationWarehouseId,
      notes: this.notes || undefined,
      lines: [{ product_id: item.product_id, variant_id: item.variant_id || undefined, quantity: this.quantity }]
    }).subscribe({
      next: () => { this.saving = false; this.quantity = null; this.notes = ''; this.refreshTransfers(); },
      error: (err) => { this.saving = false; this.error = err?.error?.detail || 'No se pudo crear el traslado.'; }
    });
  }

  runAction(action: 'dispatch' | 'cancel' | 'receive', transfer: InventoryTransfer, line?: InventoryTransfer['lines'][number]): void {
    if (!this.canManageInventory) return;
    const actionKey = `${transfer.id}:${action}:${line?.id || ''}`;
    if (this.busyActions[actionKey]) return;
    this.error = '';
    const request = action === 'dispatch' ? this.inventory.dispatchTransfer(transfer.id)
      : action === 'cancel' ? this.inventory.cancelTransfer(transfer.id)
      : this.inventory.receiveTransfer(transfer.id, [{ line_id: line!.id, quantity: this.receiveQty[line!.id] }]);
    this.busyActions[actionKey] = true;
    request.subscribe({
      next: () => { this.busyActions[actionKey] = false; this.refreshTransfers(); },
      error: (err) => { this.busyActions[actionKey] = false; this.error = err?.error?.detail || 'No se pudo actualizar el traslado.'; }
    });
  }

  pending(line: InventoryTransfer['lines'][number]): number { return Math.max(0, line.quantity - line.received_quantity); }
}
