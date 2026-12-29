import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, DestroyRef, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule, Router, ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { ReturnService, ReturnOrder } from '../../../core/services/return.service';
import { AuthService } from '../../../core/services/auth.service';
import { formatCompanyDate } from '../../../core/utils/company-date';
import { PermissionService } from '../../../core/services/permission.service';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { debounceTime, finalize, Subject } from 'rxjs';

@Component({
    selector: 'app-return-list',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent, CommonModule, RouterModule, FormsModule, RequestFeedbackComponent],
    templateUrl: './return-list.component.html'
})
export class ReturnListComponent implements OnInit {
    readonly list = { query: '', page: 0, pageSize: 50, rows: [] as ReturnOrder[], hasNext: false };
    private readonly searches = new Subject<string>();
    private readonly destroyRef = inject(DestroyRef);
    readonly processing = new Set<string>();
    private request = 0;
    loading = false;
    errorMessage = '';
    filterStatus = '';

    private returnService = inject(ReturnService);
    private router = inject(Router);
    private route = inject(ActivatedRoute, { optional: true });

    get returnTo(): string {
        const params = new URLSearchParams();
        if (this.list.query) params.set('search', this.list.query);
        if (this.filterStatus) params.set('status', this.filterStatus);
        if (this.list.page) params.set('page', String(this.list.page));
        return '/returns' + (params.size ? '?' + params.toString() : '');
    }
    private cdr = inject(ChangeDetectorRef);
    private auth = inject(AuthService);
    private permissions = inject(PermissionService);

    formatDate(value: string | null | undefined): string {
        return formatCompanyDate(value, this.auth.currentCompanyValue?.timezone || 'America/Bogota');
    }

    get canManageSales(): boolean { return this.permissions.hasPermission('manage_sales'); }

    ngOnInit() {
        const params = this.route?.snapshot.queryParamMap;
        this.list.query = (params?.get('search') || '').slice(0, 120);
        const status = params?.get('status') || '';
        this.filterStatus = ['PENDING', 'APPROVED', 'REJECTED'].includes(status) ? status : '';
        const page = Number(params?.get('page') || 0);
        this.list.page = Number.isSafeInteger(page) && page > 0 ? Math.min(page, 10000) : 0;
        this.searches.pipe(debounceTime(200), takeUntilDestroyed(this.destroyRef)).subscribe(() => this.loadReturns());
        this.loadReturns();
    }

    search(value: string): void {
        this.list.query = value;
        this.list.page = 0;
        ++this.request;
        this.loading = true;
        this.searches.next(value);
    }

    changePage(page: number): void {
        if (this.loading || page < 0 || (page > this.list.page && !this.list.hasNext)) return;
        this.list.page = page;
        this.loadReturns();
    }

    changeStatus(): void {
        this.list.page = 0;
        this.loadReturns();
    }

    loadReturns() {
        const request = ++this.request;
        this.loading = true;
        this.errorMessage = '';
        this.returnService.getReturns(undefined, this.filterStatus || undefined, true, {
            search: this.list.query.trim(), skip: this.list.page * this.list.pageSize, limit: this.list.pageSize + 1
        }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: (data) => {
                if (request !== this.request) return;
                this.list.hasNext = data.length > this.list.pageSize;
                this.list.rows = data.slice(0, this.list.pageSize);
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (request !== this.request) return;
                this.loading = false;
                this.errorMessage = 'No pudimos cargar las devoluciones. Revisa tu conexión e inténtalo de nuevo.';
                this.cdr.detectChanges();
            }
        });
    }

    approveReturn(ret: ReturnOrder) {
        if (!this.canManageSales || this.processing.has(ret.id)) return;
        this.processing.add(ret.id);
        Swal.fire({
            title: 'Aprobar Devolución',
            text: `¿Aprobar esta devolución por ${this.formatCurrency(ret.total_refund)}? El inventario será restaurado.`,
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Sí, aprobar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.returnService.approveReturn(ret.id, true).pipe(finalize(() => this.processing.delete(ret.id))).subscribe({
                    next: (updated) => {
                        this.updateReturn(updated);
                        this.cdr.detectChanges();
                        Swal.fire('Aprobada', 'La devolución fue aprobada y el inventario restaurado.', 'success');
                    },
                    error: (err) => {
                        Swal.fire('Error', err.error?.detail || 'No se pudo aprobar', 'error');
                    }
                });
            } else this.processing.delete(ret.id);
        });
    }

    rejectReturn(ret: ReturnOrder) {
        if (!this.canManageSales || this.processing.has(ret.id)) return;
        this.processing.add(ret.id);
        Swal.fire({
            title: 'Rechazar Devolución',
            text: '¿Estás seguro de rechazar esta devolución?',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, rechazar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.returnService.rejectReturn(ret.id, true).pipe(finalize(() => this.processing.delete(ret.id))).subscribe({
                    next: (updated) => {
                        this.updateReturn(updated);
                        this.cdr.detectChanges();
                        Swal.fire('Rechazada', 'La devolución fue rechazada.', 'info');
                    },
                    error: (err) => {
                        Swal.fire('Error', err.error?.detail || 'No se pudo rechazar', 'error');
                    }
                });
            } else this.processing.delete(ret.id);
        });
    }

    private updateReturn(updated: ReturnOrder): void {
        this.list.rows = this.list.rows.map(item => item.id === updated.id ? updated : item);
        if (this.filterStatus && updated.status !== this.filterStatus) this.loadReturns();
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

    getTypeLabel(type: string): string {
        return type === 'TOTAL' ? 'Total' : 'Parcial';
    }

    formatCurrency(value: number): string {
        const currency = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';
        return new Intl.NumberFormat('es-CO', { style: 'currency', currency, minimumFractionDigits: 0 }).format(value);
    }

    createReturn() {
        if (!this.canManageSales) return;
        this.router.navigate(['/returns/new']);
    }
}
