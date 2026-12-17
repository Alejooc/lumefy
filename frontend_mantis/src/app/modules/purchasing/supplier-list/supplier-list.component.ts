import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';

import { RouterModule } from '@angular/router';
import { SupplierService, Supplier } from '../../../core/services/supplier.service';
import { PermissionService } from '../../../core/services/permission.service';

@Component({
    selector: 'app-supplier-list',
    standalone: true,
    imports: [RouterModule],
    templateUrl: './supplier-list.component.html',
    styleUrls: ['./supplier-list.component.scss']
})
export class SupplierListComponent implements OnInit {
    private supplierService = inject(SupplierService);
    private cdr = inject(ChangeDetectorRef);
    private permissions = inject(PermissionService);
    suppliers: Supplier[] = [];
    isLoading = false;
    loadError = '';

    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    ngOnInit() {
        this.loadSuppliers();
    }

    loadSuppliers() {
        this.isLoading = true;
        this.loadError = '';
        this.supplierService.getSuppliers().subscribe({
            next: (data) => {
                this.suppliers = data;
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.loadError = 'No se pudieron cargar los proveedores.';
                this.isLoading = false;
                this.cdr.detectChanges();
            }
        });
    }

    deleteSupplier(id: string) {
        if (!this.canManageInventory) return;
        if (confirm('Are you sure you want to delete this supplier?')) {
            this.supplierService.deleteSupplier(id).subscribe(() => {
                this.loadSuppliers();
            });
        }
    }
}
