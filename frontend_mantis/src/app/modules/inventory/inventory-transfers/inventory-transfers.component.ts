import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { Branch } from '../../../core/services/branch.service';
import { InventoryItem, InventoryService, InventoryTransfer, InventoryWarehouse } from '../inventory.service';
import { PermissionService } from '../../../core/services/permission.service';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import Swal from 'src/app/theme/shared/services/panel-alert';

@Component({
  selector: 'app-inventory-transfers',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule, RouterModule, RequestFeedbackComponent, PanelPaginationComponent],
  templateUrl: './inventory-transfers.component.html'
})
export class InventoryTransfersComponent implements OnInit, OnDestroy {
  private readonly api = inject(ApiService);
  private readonly inventory = inject(InventoryService);
  private readonly permissions = inject(PermissionService);
  branches: Branch[] = [];
  warehouses: InventoryWarehouse[] = [];
  stock: InventoryItem[] = [];
  transfers: InventoryTransfer[] = [];
  search = '';
  statusFilter: InventoryTransfer['status'] | '' = '';
  page = 0;
  readonly pageSize = 25;
  hasNext = false;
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
  uncertainReceipts = new Set<string>();
  receiptReviewReady = false;
  private stockRequestId = 0;
  private transfersRequestId = 0;
  private readonly beforeUnload = (event: BeforeUnloadEvent) => {
    if (this.hasDraftChanges || this.saving) { event.preventDefault(); event.returnValue = ''; }
  };
  get hasDraftChanges(): boolean { return !!this.stockItemId || this.quantity !== null || !!this.notes.trim(); }

  async canDeactivate(): Promise<boolean> {
    if (this.saving) return false;
    if (!this.hasDraftChanges) return true;
    const result = await Swal.fire({
      title: 'Hay un traslado sin guardar', text: 'Si sales, perderás el borrador actual.',
      icon: 'warning', showCancelButton: true, confirmButtonText: 'Descartar borrador', cancelButtonText: 'Seguir editando'
    });
    return result.isConfirmed;
  }

  get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

  ngOnInit(): void {
    window.addEventListener('beforeunload', this.beforeUnload);
    this.loadBranches();
    this.loadWarehouses();
    this.refreshTransfers();
  }

  ngOnDestroy(): void { window.removeEventListener('beforeunload', this.beforeUnload); }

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
    this.inventory.getInventory(this.sourceBranchId, undefined, this.sourceWarehouseId, true).subscribe({
      next: (rows) => { if (requestId !== this.stockRequestId) return; this.stock = rows; this.loaded.stock = true; this.loading.stock = false; },
      error: () => { if (requestId !== this.stockRequestId) return; this.loading.stock = false; this.loadErrors.stock = 'No se pudo cargar el inventario de origen.'; }
    });
  }

  refreshTransfers(): void {
    const requestId = ++this.transfersRequestId;
    this.loading.transfers = true; delete this.loadErrors.transfers;
    this.inventory.getTransfers(this.statusFilter || undefined, this.search, this.page * this.pageSize, this.pageSize + 1).subscribe({
      next: (rows) => {
        if (requestId !== this.transfersRequestId) return;
        if (!rows.length && this.page > 0) { this.page--; this.refreshTransfers(); return; }
        this.hasNext = rows.length > this.pageSize;
        this.transfers = rows.slice(0, this.pageSize);
        this.loaded.transfers = true; this.loading.transfers = false;
        if (this.uncertainReceipts.size) this.receiptReviewReady = [...this.uncertainReceipts].every(id => rows.some(row => row.id === id));
      },
      error: () => { if (requestId !== this.transfersRequestId) return; this.loading.transfers = false; this.loadErrors.transfers = 'No se pudieron cargar los traslados.'; }
    });
  }

  searchTransfers(): void { this.page = 0; this.refreshTransfers(); }

  changePage(page: number): void {
    if (this.loading.transfers || page < 0 || (page > this.page && !this.hasNext)) return;
    this.page = page;
    this.refreshTransfers();
  }

  canReceive(line: InventoryTransfer['lines'][number]): boolean {
    const quantity = Number(this.receiveQty[line.id]);
    return Number.isFinite(quantity) && quantity > 0 && quantity <= this.pending(line);
  }

  transferBusy(id: string): boolean {
    return this.uncertainReceipts.size > 0 ||
      Object.keys(this.busyActions).some(key => key.startsWith(id + ':') && this.busyActions[key]);
  }

  acknowledgeReceipts(): void {
    if (!this.receiptReviewReady || this.loading.transfers) return;
    for (const transfer of this.transfers) {
      if (this.uncertainReceipts.has(transfer.id)) {
        for (const line of transfer.lines) delete this.receiveQty[line.id];
      }
    }
    this.uncertainReceipts.clear();
    this.receiptReviewReady = false;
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
      next: () => { this.saving = false; this.quantity = null; this.notes = ''; this.stockItemId = ''; this.refreshTransfers(); },
      error: (err) => { this.saving = false; this.error = err?.error?.detail || 'No se pudo crear el traslado.'; }
    });
  }

  async runAction(action: 'dispatch' | 'cancel' | 'receive', transfer: InventoryTransfer, line?: InventoryTransfer['lines'][number]): Promise<void> {
    if (!this.canManageInventory || this.transferBusy(transfer.id)) return;
    if (action === 'receive' && (!line || !this.canReceive(line))) return;
    const actionKey = `${transfer.id}:${action}:${line?.id || ''}`;
    if (this.busyActions[actionKey]) return;
    this.busyActions[actionKey] = true;
    if (action === 'cancel' || action === 'dispatch') {
      const result = await Swal.fire({
        title: action === 'cancel' ? '¿Cancelar este traslado?' : '¿Despachar este traslado?',
        text: action === 'cancel' ? 'El borrador quedará cancelado y no podrá despacharse.'
          : 'El despacho moverá las existencias de origen al tránsito.',
        icon: 'warning', showCancelButton: true, focusCancel: true, reverseButtons: true,
        confirmButtonText: action === 'cancel' ? 'Sí, cancelar traslado' : 'Sí, despachar', cancelButtonText: 'Volver'
      });
      if (!result.isConfirmed) { this.busyActions[actionKey] = false; return; }
    }
    this.error = '';
    const request = action === 'dispatch' ? this.inventory.dispatchTransfer(transfer.id)
      : action === 'cancel' ? this.inventory.cancelTransfer(transfer.id)
      : this.inventory.receiveTransfer(transfer.id, [{ line_id: line!.id, quantity: this.receiveQty[line!.id] }]);
    request.subscribe({
      next: () => {
        this.busyActions[actionKey] = false;
        if (action === 'receive' && line) delete this.receiveQty[line.id];
        this.refreshTransfers();
      },
      error: (err) => {
        this.busyActions[actionKey] = false;
        if (action === 'receive' && (err?.status === 0 || err?.status >= 500)) {
          this.uncertainReceipts.add(transfer.id);
          this.receiptReviewReady = false;
          this.search = transfer.code;
          this.statusFilter = '';
          this.page = 0;
          this.refreshTransfers();
          if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(() => {
            const warning = document.getElementById('transfer-receipt-warning');
            warning?.focus({ preventScroll: true });
            warning?.scrollIntoView({ block: 'start', behavior: 'instant' });
          });
          return;
        }
        this.error = err?.error?.detail || 'No se pudo actualizar el traslado.';
      }
    });
  }

  pending(line: InventoryTransfer['lines'][number]): number { return Math.max(0, line.quantity - line.received_quantity); }
}
