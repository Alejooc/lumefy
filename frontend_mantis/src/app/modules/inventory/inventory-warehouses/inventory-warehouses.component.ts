import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelLocalList } from '../../../theme/shared/components/panel-local-list';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from 'src/app/core/services/api.service';
import { Branch } from 'src/app/core/services/branch.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';
import { PermissionService } from 'src/app/core/services/permission.service';

interface Warehouse { id: string; branch_id: string; name: string; code: string; is_default: boolean; allows_ecommerce: boolean; }
interface Location { id: string; warehouse_id?: string | null; name: string; code: string; location_type: string; is_dispatch_location: boolean; }

@Component({
  selector: 'app-inventory-warehouses',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent, CommonModule, FormsModule],
  templateUrl: './inventory-warehouses.component.html'
})
export class InventoryWarehousesComponent implements OnInit {
  private api = inject(ApiService);
  private swal = inject(SweetAlertService);
  private permissions = inject(PermissionService);

  branches: Branch[] = [];
  warehouses: Warehouse[] = [];
  locations: Location[] = [];
  selectedWarehouseId = '';
  loading = false;
  saving = false;
  loadError = '';
  locationError = '';
  modalError = '';
  private locationRequest = 0;
  readonly warehouseList = new PanelLocalList<Warehouse>(item => `${item.name} ${item.code} ${this.branchName(item.branch_id)}`);
  readonly locationList = new PanelLocalList<Location>(item => `${item.name} ${item.code} ${item.location_type}`);
  showWarehouseModal = false;
  private modalReturnFocus: HTMLElement | null = null;
  showLocationModal = false;
  warehouseForm = this.newWarehouseForm();
  locationForm = this.newLocationForm();

  get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

  ngOnInit(): void { this.load(); }

  get selectedWarehouse(): Warehouse | null { return this.warehouses.find((item) => item.id === this.selectedWarehouseId) || null; }
  branchName(branchId: string): string { return this.branches.find((item) => item.id === branchId)?.name || 'Sucursal'; }

  load(): void {
    this.loading = true;
    this.loadError = '';
    this.api.get<Branch[]>('/branches', undefined, true).subscribe({ next: (branches) => {
      this.branches = branches;
      this.api.get<Warehouse[]>('/warehouses/', undefined, true).subscribe({ next: (warehouses) => {
        this.warehouses = warehouses;
        this.warehouseList.setItems(warehouses);
        this.selectedWarehouseId = warehouses.some(item => item.id === this.selectedWarehouseId)
          ? this.selectedWarehouseId : warehouses[0]?.id || '';
        this.loadLocations();
      }, error: () => this.finishLoading('No se pudieron cargar las bodegas.') });
    }, error: () => this.finishLoading('No se pudieron cargar las sucursales.') });
  }

  selectWarehouse(id: string): void {
    if (id === this.selectedWarehouseId) return;
    this.selectedWarehouseId = id;
    this.loadLocations();
  }

  locationType(type: string): string {
    return ({ RECEIVING: 'Recepción', STORAGE: 'Almacenamiento', PICKING: 'Preparación',
      DISPATCH: 'Despacho', QUARANTINE: 'Cuarentena' } as Record<string, string>)[type] || type;
  }

  loadLocations(): void {
    const request = ++this.locationRequest;
    this.locationError = '';
    this.locations = [];
    this.locationList.search('');
    this.locationList.setItems([]);
    if (!this.selectedWarehouseId) { this.loading = false; return; }
    this.loading = true;
    this.api.get<Location[]>('/inventory/locations/', { warehouse_id: this.selectedWarehouseId }, true).subscribe({
      next: (locations) => {
        if (request !== this.locationRequest) return;
        this.locations = locations; this.locationList.setItems(locations); this.loading = false;
      },
      error: () => {
        if (request !== this.locationRequest) return;
        this.loading = false; this.locationError = 'No se pudieron cargar las ubicaciones.';
      }
    });
  }

  openWarehouseModal(): void {
    if (!this.canManageInventory) return;
    this.warehouseForm = this.newWarehouseForm();
    this.openModal('warehouse');
  }
  openLocationModal(): void {
    if (!this.canManageInventory || !this.selectedWarehouse) return;
    this.locationForm = this.newLocationForm();
    this.openModal('location');
  }

  saveWarehouse(): void {
    if (!this.canManageInventory || this.saving) return;
    if (!this.warehouseForm.branch_id || !this.warehouseForm.name.trim() || !this.warehouseForm.code.trim()) {
      this.modalError = 'Completa la sucursal, el nombre y el código.';
      this.document.getElementById(!this.warehouseForm.branch_id ? 'warehouse-branch' :
        !this.warehouseForm.name.trim() ? 'warehouse-name' : 'warehouse-code')?.focus(); return;
    }
    this.modalError = '';
    this.saving = true;
    this.api.post<Warehouse>('/warehouses/', { ...this.warehouseForm, name: this.warehouseForm.name.trim(), code: this.warehouseForm.code.trim() }, undefined, true).subscribe({
      next: (warehouse) => { this.closeModal('warehouse'); this.selectedWarehouseId = warehouse.id; this.warehouseList.search('');
        this.saving = false; this.swal.success('Bodega creada'); this.load(); },
      error: (err) => { this.saving = false; this.modalError = this.errorDetail(err, 'No se pudo crear la bodega. Revisa los datos e inténtalo de nuevo.'); }
    });
  }

  saveLocation(): void {
    const warehouse = this.selectedWarehouse;
    if (!this.canManageInventory || !warehouse || this.saving) return;
    if (!this.locationForm.name.trim() || !this.locationForm.code.trim()) {
      this.modalError = 'Completa el nombre y el código.';
      this.document.getElementById(!this.locationForm.name.trim() ? 'location-name' : 'location-code')?.focus(); return;
    }
    this.modalError = '';
    this.saving = true;
    this.api.post<Location>('/inventory/locations/', { ...this.locationForm, branch_id: warehouse.branch_id, warehouse_id: warehouse.id, name: this.locationForm.name.trim(), code: this.locationForm.code.trim() }, undefined, true).subscribe({
      next: () => { this.closeModal('location'); this.saving = false; this.swal.success('Ubicación creada'); this.loadLocations(); },
      error: (err) => { this.saving = false; this.modalError = this.errorDetail(err, 'No se pudo crear la ubicación. Revisa los datos e inténtalo de nuevo.'); }
    });
  }

  closeWarehouseModal(): void { this.closeModal('warehouse'); }
  closeLocationModal(): void { this.closeModal('location'); }

  handleModalKeydown(event: KeyboardEvent, kind: 'warehouse' | 'location'): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      if (!this.saving) this.closeModal(kind);
      return;
    }
    if (event.key !== 'Tab') return;
    const dialog = event.currentTarget as HTMLElement;
    const focusable = Array.from(dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
    ));
    if (!focusable.length) { event.preventDefault(); dialog.focus(); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (event.shiftKey && (this.document.activeElement === first || this.document.activeElement === dialog)) {
      event.preventDefault(); last.focus();
    } else if (!event.shiftKey && this.document.activeElement === last) {
      event.preventDefault(); first.focus();
    }
  }

  private openModal(kind: 'warehouse' | 'location'): void {
    this.modalError = '';
    this.modalReturnFocus = this.document.activeElement instanceof HTMLElement ? this.document.activeElement : null;
    if (kind === 'warehouse') this.showWarehouseModal = true;
    else this.showLocationModal = true;
    setTimeout(() => {
      const focusInitialControl = () => this.document.getElementById(kind === 'warehouse' ? 'warehouse-branch' : 'location-name')?.focus();
      if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(focusInitialControl);
      else focusInitialControl();
    }, 0);
  }

  private closeModal(kind: 'warehouse' | 'location'): void {
    if (kind === 'warehouse') this.showWarehouseModal = false;
    else this.showLocationModal = false;
    const returnFocus = this.modalReturnFocus;
    this.modalReturnFocus = null;
    setTimeout(() => {
      const restoreFocus = () => returnFocus?.focus();
      if (typeof globalThis.requestAnimationFrame === 'function') globalThis.requestAnimationFrame(restoreFocus);
      else restoreFocus();
    }, 0);
  }

  private get document(): Document { return globalThis.document; }

  private errorDetail(error: { error?: { detail?: unknown } }, fallback: string): string {
    return typeof error?.error?.detail === 'string' ? error.error.detail : fallback;
  }

  private finishLoading(message: string): void { this.loading = false; this.loadError = message; }
  private newWarehouseForm() { return { branch_id: this.branches[0]?.id || '', name: '', code: '', is_default: false, allows_ecommerce: true }; }
  private newLocationForm() { return { name: '', code: '', location_type: 'STORAGE', is_dispatch_location: false }; }
}
