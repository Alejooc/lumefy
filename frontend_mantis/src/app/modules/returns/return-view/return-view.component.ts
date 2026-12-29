import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, ActivatedRoute, Router } from '@angular/router';
import { ReturnService, ReturnOrder } from '../../../core/services/return.service';
import { AuthService } from '../../../core/services/auth.service';
import { formatCompanyDate } from '../../../core/utils/company-date';
import { PermissionService } from '../../../core/services/permission.service';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { returnListUrl } from '../return-list-url';

@Component({
    selector: 'app-return-view',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, RouterModule, RequestFeedbackComponent],
    templateUrl: './return-view.component.html'
})
export class ReturnViewComponent implements OnInit {
    returnOrder: ReturnOrder | null = null;
    loading = false;
    errorMessage = '';
    canRetryLoad = true;
    private returnId: string | null = null;

    private route = inject(ActivatedRoute);
    private router = inject(Router, { optional: true });

    backToReturns(): void {
        void this.router?.navigateByUrl(returnListUrl(this.route.snapshot?.queryParamMap.get('returnTo')));
    }
    private returnService = inject(ReturnService);
    private cdr = inject(ChangeDetectorRef);
    private auth = inject(AuthService);
    private permissions = inject(PermissionService);
    formatDate(value: string | null | undefined): string {
        return formatCompanyDate(value, this.auth.currentCompanyValue?.timezone || 'America/Bogota');
    }

    get canManageSales() { return this.permissions.hasPermission('manage_sales'); }

    ngOnInit() {
        this.route.paramMap.subscribe(params => {
            const id = params.get('id');
            if (id) {
                this.loadReturn(id);
            }
        });
    }

    loadReturn(id: string) {
        this.returnId = id;
        this.returnOrder = null;
        this.canRetryLoad = true;
        this.loading = true;
        this.errorMessage = '';
        this.returnService.getReturn(id).subscribe({
            next: (data) => {
                if (this.returnId !== id) return;
                this.returnOrder = data;
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: (error) => {
                if (this.returnId !== id) return;
                this.loading = false;
                this.canRetryLoad = ![403, 404].includes(error?.status);
                this.errorMessage = error?.status === 403 ? 'No tienes permiso para ver esta devolución.'
                    : error?.status === 404 ? 'Esta devolución ya no está disponible.'
                    : 'No pudimos cargar esta devolución.';
                this.cdr.detectChanges();
            }
        });
    }

    retryLoad() {
        if (this.returnId) this.loadReturn(this.returnId);
    }

    approveReturn(ret: ReturnOrder) {
        if (!this.canManageSales || this.loading) return;
        Swal.fire({
            title: 'Aprobar Devolución',
            text: `¿Aprobar esta devolución por ${this.formatCurrency(ret.total_refund)}? El inventario será restaurado.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Sí, aprobar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.loading = true;
                this.returnService.approveReturn(ret.id).subscribe({
                    next: (updated) => {
                        this.returnOrder = updated;
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Aprobada', 'La devolución fue aprobada y el inventario restaurado.', 'success');
                    },
                    error: (err) => {
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Error', err.error?.detail || 'No se pudo aprobar', 'error');
                    }
                });
            }
        });
    }

    rejectReturn(ret: ReturnOrder) {
        if (!this.canManageSales || this.loading) return;
        Swal.fire({
            title: 'Rechazar Devolución',
            text: '¿Estás seguro de rechazar esta devolución?',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, rechazar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.loading = true;
                this.returnService.rejectReturn(ret.id).subscribe({
                    next: (updated) => {
                        this.returnOrder = updated;
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Rechazada', 'La devolución fue rechazada.', 'info');
                    },
                    error: (err) => {
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Error', err.error?.detail || 'No se pudo rechazar', 'error');
                    }
                });
            }
        });
    }

    registerRefund(ret: ReturnOrder) {
        if (!this.canManageSales || this.loading) return;
        Swal.fire({
            title: 'Registrar reembolso manual',
            text: `La devolución aprobada es por ${this.formatCurrency(ret.total_refund)}. Escribe la referencia de la transferencia o reverso realizado.`,
            input: 'text',
            inputPlaceholder: 'Referencia del reembolso',
            inputAttributes: { maxlength: '160', autocapitalize: 'off' },
            showCancelButton: true,
            confirmButtonText: 'Registrar reembolso',
            cancelButtonText: 'Cancelar',
            inputValidator: (value) => !value || value.trim().length < 3 ? 'Indica una referencia válida.' : undefined
        }).then((result) => {
            if (!result.isConfirmed || !result.value) return;
            this.loading = true;
            this.returnService.registerManualRefund(ret.id, result.value.trim()).subscribe({
                next: (updated) => {
                    this.returnOrder = updated;
                    this.loading = false;
                    this.cdr.detectChanges();
                    Swal.fire('Reembolso registrado', 'La referencia quedó asociada a la devolución y se notificó al comprador.', 'success');
                },
                error: (err) => {
                    this.loading = false;
                    this.cdr.detectChanges();
                    Swal.fire('Error', err.error?.detail || 'No se pudo registrar el reembolso', 'error');
                }
            });
        });
    }

    getStatusBadge(status: string): string {
        switch (status) {
            case 'PENDING': return 'badge bg-warning text-dark';
            case 'APPROVED': return 'badge bg-success';
            case 'REJECTED': return 'badge bg-danger';
            default: return 'badge bg-secondary';
        }
    }

    getStatusLabel(status: string): string {
        switch (status) {
            case 'PENDING': return 'Pendiente';
            case 'APPROVED': return 'Aprobada';
            case 'REJECTED': return 'Rechazada';
            default: return status;
        }
    }

    formatCurrency(value: number): string {
        if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
        const currency = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';
        return new Intl.NumberFormat('es-CO', { style: 'currency', currency, minimumFractionDigits: 0 }).format(value);
    }

    getRefundStatusLabel(status?: string): string {
        return { PENDING: 'Pendiente de reembolso', REFUNDED: 'Reembolsado', NOT_REQUIRED: 'No requiere reembolso' }[status || 'NOT_REQUIRED'] || status || 'No definido';
    }

    getRefundStatusBadge(status?: string): string {
        return { PENDING: 'badge bg-warning text-dark', REFUNDED: 'badge bg-success', NOT_REQUIRED: 'badge bg-secondary' }[status || 'NOT_REQUIRED'] || 'badge bg-secondary';
    }
}
