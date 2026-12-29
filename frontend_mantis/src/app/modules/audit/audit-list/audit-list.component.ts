import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { AuditService, AuditLog } from '../../../core/services/audit.service';
import { ApiService } from '../../../core/services/api.service';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';

interface AuditUserOption {
    id: string;
    full_name: string;
    email: string;
}

@Component({
    selector: 'app-audit-list',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent, CommonModule, FormsModule],
    templateUrl: './audit-list.component.html',
    styleUrls: ['./audit-list.component.scss']
})
export class AuditListComponent implements OnInit {
    private auditService = inject(AuditService);
    private apiService = inject(ApiService);
    private cdr = inject(ChangeDetectorRef);

    logs: AuditLog[] = [];
    isLoading = false;
    logsLoadError = '';
    usersLoadError = '';
    hasLoadedLogs = false;

    // Filters
    filterAction = '';
    filterEntityType = '';
    filterUserId = '';
    dateFrom = '';
    dateTo = '';
    search = '';
    page = 0;
    readonly pageSize = 50;
    hasNext = false;
    private request = 0;

    // Users for dropdown
    users: AuditUserOption[] = [];

    // Known action types
    actionTypes = ['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT', 'EXPORT', 'STATUS_CHANGE'];

    // Known entity types
    entityTypes = ['Product', 'Sale', 'Client', 'PurchaseOrder', 'Inventory', 'User', 'Branch', 'Company'];

    ngOnInit() {
        this.loadUsers();
        this.loadLogs();
    }

    loadUsers() {
        this.usersLoadError = '';
        this.apiService.get<AuditUserOption[]>('/audit/users', {}, true).subscribe({
            next: (data) => {
                this.users = data;
                this.cdr.detectChanges();
            },
            error: () => { this.usersLoadError = 'No se pudieron cargar los usuarios del filtro.'; this.cdr.detectChanges(); }
        });
    }

    loadLogs() {
        const request = ++this.request;
        if (this.dateFrom && this.dateTo && this.dateFrom > this.dateTo) {
            this.isLoading = false; this.logsLoadError = 'La fecha final debe ser posterior o igual a la inicial.'; return;
        }
        this.isLoading = true;
        this.logsLoadError = '';
        const filters: { user_id?: string; action?: string; entity_type?: string; date_from?: string; date_to?: string; search?: string } = {};
        if (this.search.trim()) filters.search = this.search.trim();
        if (this.filterAction) filters.action = this.filterAction;
        if (this.filterEntityType) filters.entity_type = this.filterEntityType;
        if (this.filterUserId) filters.user_id = this.filterUserId;
        if (this.dateFrom) filters.date_from = this.dateFrom;
        if (this.dateTo) filters.date_to = this.dateTo;

        this.auditService.getAuditLogs(this.page + 1, this.pageSize, filters).subscribe({
            next: (logs) => {
                if (request !== this.request) return;
                if (!logs.length && this.page > 0) { this.page--; this.loadLogs(); return; }
                this.hasNext = logs.length === this.pageSize;
                this.logs = logs;
                this.hasLoadedLogs = true;
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (request !== this.request) return;
                this.isLoading = false;
                this.logsLoadError = 'No se pudieron cargar los registros de auditoría.';
                this.cdr.detectChanges();
            }
        });
    }

    applyFilters() {
        this.page = 0;
        this.loadLogs();
    }
    changePage(page: number): void {
        if (this.isLoading || page < 0 || (page > this.page && !this.hasNext)) return;
        this.page = page; this.loadLogs();
    }

    clearFilters() {
        this.filterAction = '';
        this.filterEntityType = '';
        this.filterUserId = '';
        this.dateFrom = '';
        this.dateTo = '';
        this.search = '';
        this.page = 0;
        this.loadLogs();
    }

    get hasActiveFilters(): boolean {
        return !!(this.filterAction || this.filterEntityType || this.filterUserId || this.dateFrom || this.dateTo || this.search);
    }

    getBadgeClass(action: string): string {
        switch (action) {
            case 'CREATE': return 'bg-success';
            case 'UPDATE': return 'bg-warning text-dark';
            case 'DELETE': return 'bg-danger';
            case 'LOGIN': return 'bg-info';
            case 'LOGOUT': return 'bg-secondary';
            case 'STATUS_CHANGE': return 'bg-primary';
            default: return 'bg-secondary';
        }
    }
}
