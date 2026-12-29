import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { SupplierService, Supplier } from '../../../core/services/supplier.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { PanelToolbarDirective } from '../../../theme/shared/components/panel-layout.directives';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';

@Component({
  selector: 'app-supplier-list',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent,
    PanelToolbarDirective, FormsModule, RouterModule],
  templateUrl: './supplier-list.component.html',
  styleUrls: ['./supplier-list.component.scss']
})
export class SupplierListComponent implements OnInit {
  private service = inject(SupplierService);
  private cdr = inject(ChangeDetectorRef);
  private permissions = inject(PermissionService);
  private alerts = inject(SweetAlertService);
  private request = 0;
  suppliers: Supplier[] = [];
  isLoading = false;
  loadError = '';
  search = '';
  page = 0;
  readonly pageSize = 50;
  hasNext = false;
  get canManageInventory() { return this.permissions.hasPermission('manage_inventory'); }

  ngOnInit() { this.loadSuppliers(); }

  loadSuppliers(reset = true) {
    if (reset) this.page = 0;
    const request = ++this.request;
    this.isLoading = true;
    this.loadError = '';
    this.service.getSuppliers(this.search, this.page * this.pageSize, this.pageSize + 1).subscribe({
      next: data => {
        if (request !== this.request) return;
        this.hasNext = data.length > this.pageSize;
        this.suppliers = data.slice(0, this.pageSize);
        this.isLoading = false;
        this.cdr.markForCheck();
      },
      error: () => {
        if (request !== this.request) return;
        this.isLoading = false;
        this.loadError = 'No se pudieron cargar los proveedores. Se conservó la búsqueda.';
        this.cdr.markForCheck();
      }
    });
  }

  clearSearch() { this.search = ''; this.loadSuppliers(); }
  previous() { if (this.page > 0 && !this.isLoading) { this.page--; this.loadSuppliers(false); } }
  next() { if (this.hasNext && !this.isLoading) { this.page++; this.loadSuppliers(false); } }

  async deleteSupplier(supplier: Supplier) {
    if (!this.canManageInventory || !await this.alerts.confirmDelete('al proveedor ' + supplier.name)) return;
    this.service.deleteSupplier(supplier.id).subscribe({
      next: () => { this.alerts.success('Proveedor eliminado'); this.loadSuppliers(false); },
      error: () => this.alerts.error('No se pudo eliminar el proveedor', 'Intenta de nuevo.')
    });
  }
}
