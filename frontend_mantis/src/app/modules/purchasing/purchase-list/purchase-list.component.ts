import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { PurchaseService, PurchaseOrder } from '../../../core/services/purchase.service';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { ExportService } from '../../../core/services/export.service';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { PermissionService } from '../../../core/services/permission.service';
import { FormsModule } from '@angular/forms';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { PanelToolbarDirective } from '../../../theme/shared/components/panel-layout.directives';

@Component({
    selector: 'app-purchase-list',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, RouterModule, NgbDropdownModule, RequestFeedbackComponent, FormsModule, PanelPaginationComponent, PanelToolbarDirective],
    templateUrl: './purchase-list.component.html',
    styleUrls: ['./purchase-list.component.scss']
})
export class PurchaseListComponent implements OnInit {
    private purchaseService = inject(PurchaseService);
    private cdr = inject(ChangeDetectorRef);
    private exportService = inject(ExportService);
    private permissions = inject(PermissionService);
    purchases: PurchaseOrder[] = [];
    loading = false;
    loadError = false;
    search = '';
    status = '';
    private appliedSearch = '';
    private appliedStatus = '';
    page = 0;
    readonly pageSize = 50;
    hasNext = false;
    private requestId = 0;
    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    ngOnInit() {
        this.loadPurchases();
    }

    searchPurchases() {
        this.appliedSearch = this.search.trim();
        this.appliedStatus = this.status;
        this.page = 0;
        this.loadPurchases();
    }

    changePage(page: number) {
        if (this.loading || page < 0 || (page > this.page && !this.hasNext)) return;
        this.page = page;
        this.loadPurchases();
    }

    loadPurchases() {
        const requestId = ++this.requestId;
        this.loading = true;
        this.loadError = false;
        this.cdr.detectChanges();
        this.purchaseService.getPurchases(this.appliedStatus || undefined, this.appliedSearch, this.page * this.pageSize, this.pageSize + 1).subscribe({
            next: (data) => {
                if (requestId !== this.requestId) return;
                this.hasNext = data.length > this.pageSize;
                this.purchases = data.slice(0, this.pageSize);
                this.loadError = false;
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (requestId !== this.requestId) return;
                this.loadError = true;
                this.loading = false;
                this.cdr.detectChanges();
            }
        });
    }

    getStatusClass(status: string): string {
        switch (status) {
            case 'DRAFT': return 'badge bg-secondary';
            case 'VALIDATION': return 'badge bg-warning text-dark';
            case 'CONFIRMED': return 'badge bg-primary';
            case 'PARTIAL': return 'badge bg-info text-dark';
            case 'RECEIVED': return 'badge bg-success';
            case 'CANCELLED': return 'badge bg-danger';
            default: return 'badge bg-light text-dark';
        }
    }

    getStatusLabel(status: string): string {
        switch (status) {
            case 'DRAFT': return 'Borrador';
            case 'VALIDATION': return 'Validación';
            case 'CONFIRMED': return 'Confirmada';
            case 'PARTIAL': return 'Parcialmente recibida';
            case 'RECEIVED': return 'Recibida';
            case 'CANCELLED': return 'Cancelada';
            default: return status;
        }
    }

    downloadPdf(id: string) {
        this.loading = true;
        this.purchaseService.downloadPdf(id).subscribe({
            next: (blob) => {
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `OrdenCompra_${id.substring(0, 8)}.pdf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: (err) => {
                console.error('Download error:', err);
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Error', 'Error al descargar el PDF.', 'error');
            }
        });
    }

    deleteDraft(po: PurchaseOrder) {
        if (po.status !== 'DRAFT' || !this.canManageInventory || this.loading) return;
        Swal.fire({
            title: '¿Eliminar esta orden borrador?',
            text: `Se eliminará la orden ${po.id.substring(0, 8)} y no se podrá recuperar.`,
            icon: 'warning', showCancelButton: true,
            confirmButtonText: 'Eliminar borrador', cancelButtonText: 'Conservar orden',
            confirmButtonColor: '#dc3545'
        }).then(result => {
            if (!result.isConfirmed) return;
            this.loading = true;
            this.purchaseService.deletePurchase(po.id).subscribe({
                next: () => {
                    Swal.fire('Orden eliminada', 'El borrador se eliminó.', 'success');
                    this.page = 0;
                    this.loadPurchases();
                },
                error: () => {
                    this.loading = false;
                    this.cdr.detectChanges();
                    Swal.fire('No se pudo eliminar', 'La orden pudo cambiar de estado. Actualiza la lista e inténtalo de nuevo.', 'error');
                }
            });
        });
    }

    exportData(format: 'excel' | 'csv') {
        const filters: Record<string, string> = {};
        if (this.appliedSearch) filters['search'] = this.appliedSearch;
        if (this.appliedStatus) filters['status'] = this.appliedStatus;
        this.exportService.download('/purchases/export', format, filters);
    }
}
