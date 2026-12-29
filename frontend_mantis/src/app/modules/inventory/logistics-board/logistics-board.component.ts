import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { PermissionService } from '../../../core/services/permission.service';

interface BoardCard {
    id: string;
    short_id: string;
    client_name: string;
    branch_name: string;
    warehouse_name: string;
    total: number;
    item_count: number;
    created_at: string;
    shipping_address?: string;
    notes?: string;
    age_hours: number;
}

interface BoardColumn {
    key: string;
    label: string;
    icon: string;
    color: string;
    nextStatus?: string;
    nextLabel?: string;
    cards: BoardCard[];
}

type LogisticsBoardResponse = Record<string, BoardCard[]>;
interface WarehouseMetric {
    warehouse_id: string; warehouse_name: string; physical_stock: number; reserved_stock: number; available_stock: number;
    confirmed: number; picking: number; packing: number; dispatched: number; delayed: number;
}

@Component({
    selector: 'app-logistics-board',
    templateUrl: './logistics-board.component.html',
    styleUrls: ['./logistics-board.component.scss'],
    standalone: true,
    imports: [PanelHeaderComponent, CommonModule, SharedModule]
})
export class LogisticsBoardComponent implements OnInit {
    private api = inject(ApiService);
    private swal = inject(SweetAlertService);
    private router = inject(Router);
    private cdr = inject(ChangeDetectorRef);
    private permissions = inject(PermissionService);
    get canManage(): boolean { return this.permissions.hasPermission('manage_sales'); }
    query = '';
    readonly pageSize = 25;
    hasMore: Record<string, boolean> = {};
    loadingColumn = '';
    moving = false;
    private searchTimer?: ReturnType<typeof setTimeout>;

    columns: BoardColumn[] = [
        { key: 'CONFIRMED', label: 'Confirmados', icon: 'ti ti-clipboard', color: '#4680ff', nextStatus: 'PICKING', nextLabel: 'Iniciar Picking', cards: [] },
        { key: 'PICKING', label: 'En Picking', icon: 'ti ti-box', color: '#e58a00', nextStatus: 'PACKING', nextLabel: 'Listo para Empacar', cards: [] },
        { key: 'PACKING', label: 'Empacando', icon: 'ti ti-box', color: '#2ca87f', nextStatus: 'DISPATCHED', nextLabel: 'Despachar', cards: [] },
        { key: 'DISPATCHED', label: 'Despachados', icon: 'ti ti-truck', color: '#673ab7', nextStatus: 'DELIVERED', nextLabel: 'Entregado', cards: [] }
    ];
    isLoading = false;
    metrics: WarehouseMetric[] = [];
    boardLoadError = '';
    metricsLoadError = '';
    hasLoadedBoard = false;
    metricsLoading = false;
    private boardRequestId = 0;
    private metricsRequestId = 0;

    ngOnInit(): void {
        this.loadBoard();
    }

    search(value: string): void {
        this.query = value;
        this.boardRequestId++;
        clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => this.loadBoard(false), 300);
    }

    loadBoard(refreshMetrics = true) {
        clearTimeout(this.searchTimer);
        const requestId = ++this.boardRequestId;
        this.isLoading = true;
        this.boardLoadError = '';
        this.api.get<LogisticsBoardResponse>('/logistics/board', {
            search: this.query.trim(), limit: this.pageSize + 1
        }, true).subscribe({
            next: (data) => {
                if (requestId !== this.boardRequestId) return;
                for (const column of this.columns) {
                    const cards = data[column.key] || [];
                    this.hasMore[column.key] = cards.length > this.pageSize;
                    column.cards = cards.slice(0, this.pageSize);
                }
                this.hasLoadedBoard = true;
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (requestId !== this.boardRequestId) return;
                this.isLoading = false;
                this.boardLoadError = 'No se pudo cargar el tablero de preparación y despacho.';
                this.cdr.detectChanges();
            }
        });
        if (refreshMetrics) this.loadMetrics();
    }

    loadMore(column: BoardColumn): void {
        if (this.loadingColumn || !this.hasMore[column.key]) return;
        const request = this.boardRequestId;
        this.loadingColumn = column.key;
        this.api.get<LogisticsBoardResponse>('/logistics/board', {
            search: this.query.trim(), stage: column.key, skip: column.cards.length, limit: this.pageSize + 1
        }, true).subscribe({
            next: data => {
                this.loadingColumn = '';
                if (request !== this.boardRequestId) return;
                const cards = data[column.key] || [];
                this.hasMore[column.key] = cards.length > this.pageSize;
                column.cards.push(...cards.slice(0, this.pageSize));
                this.cdr.detectChanges();
            },
            error: () => {
                this.loadingColumn = '';
                if (request !== this.boardRequestId) return;
                this.boardLoadError = 'No se pudieron cargar más pedidos. Actualiza el tablero para reintentar.';
                this.cdr.detectChanges();
            }
        });
    }

    loadMetrics(): void {
        const metricsRequestId = ++this.metricsRequestId;
        this.metricsLoading = true;
        this.metricsLoadError = '';
        this.api.get<WarehouseMetric[]>('/logistics/metrics').subscribe({
            next: metrics => { if (metricsRequestId !== this.metricsRequestId) return; this.metrics = metrics; this.metricsLoading = false; this.cdr.detectChanges(); },
            error: () => { if (metricsRequestId !== this.metricsRequestId) return; this.metricsLoading = false; this.metricsLoadError = 'No se pudieron cargar las métricas de bodega.'; this.cdr.detectChanges(); }
        });
    }

    moveCard(card: BoardCard, targetStatus: string) {
        if (!this.canManage || this.moving) return;
        this.moving = true;
        this.api.post<unknown>('/logistics/board/move', { sale_id: card.id, status: targetStatus }, undefined, true).subscribe({
            next: () => {
                this.moving = false;
                this.swal.success('Movido', 'Pedido movido correctamente');
                this.loadBoard();
            },
            error: (err: { error?: { detail?: string } }) => {
                this.moving = false;
                this.swal.error('Error', err?.error?.detail || 'No se pudo mover el pedido');
            }
        });
    }

    advanceCard(card: BoardCard, column: BoardColumn) {
        if (!this.canManage || this.moving || !column.nextStatus) return;
        this.swal
            .confirm(column.nextLabel || 'Mover', `Mover pedido #${card.short_id} a "${this.getColumnLabel(column.nextStatus)}"`)
            .then((result) => {
                if (result.isConfirmed && column.nextStatus) {
                    this.moveCard(card, column.nextStatus);
                }
            });
    }

    getColumnLabel(status: string): string {
        const column = this.columns.find((col) => col.key === status);
        return column?.label || status;
    }

    getTotalCount(): number {
        return this.columns.reduce((sum, col) => sum + col.cards.length, 0);
    }

    getDelayedCount(): number {
        return this.columns
            .filter(col => col.key !== 'DISPATCHED')
            .flatMap(col => col.cards)
            .filter(card => card.age_hours >= 24).length;
    }

    viewSale(id: string) {
        this.router.navigate(['/sales/view', id]);
    }

}
