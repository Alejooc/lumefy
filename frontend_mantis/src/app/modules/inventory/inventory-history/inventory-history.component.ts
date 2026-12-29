import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { InventoryService, InventoryMovement } from '../inventory.service';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { FormsModule } from '@angular/forms';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';

@Component({
    selector: 'app-inventory-history',
    templateUrl: './inventory-history.component.html',
    styleUrls: ['./inventory-history.component.scss'],
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, RouterModule, FormsModule, PanelPaginationComponent]
})
export class InventoryHistoryComponent implements OnInit {
    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private inventoryService = inject(InventoryService);
    private cdr = inject(ChangeDetectorRef);

    movements: InventoryMovement[] = [];
    isLoading = false;
    loadError = '';
    productId: string | null = null;
    branchId: string | null = null;
    page = 0;
    readonly pageSize = 25;
    hasNext = false;
    type: InventoryMovement['type'] | '' = '';
    readonly types: InventoryMovement['type'][] = ['IN', 'OUT', 'ADJ', 'TRF', 'RESERVE', 'RELEASE'];
    readonly labels: Record<InventoryMovement['type'], string> = {
        IN: 'Entrada', OUT: 'Salida', ADJ: 'Ajuste', TRF: 'Traslado', RESERVE: 'Reserva', RELEASE: 'Liberación'
    };
    private requestId = 0;

    ngOnInit(): void {
        this.productId = this.route.snapshot.paramMap.get('productId');
        this.branchId = this.route.snapshot.queryParamMap.get('branchId');

        if (this.productId) {
            this.loadHistory();
        }
    }

    loadHistory() {
        if (!this.productId) return;
        const requestId = ++this.requestId;
        this.isLoading = true;
        this.loadError = '';
        this.inventoryService.getMovements(this.productId, this.branchId || undefined, this.page * this.pageSize,
            this.pageSize + 1, this.type || undefined).subscribe({
            next: (data) => {
                if (requestId !== this.requestId) return;
                this.hasNext = data.length > this.pageSize;
                this.movements = data.slice(0, this.pageSize);
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (requestId !== this.requestId) return;
                this.isLoading = false;
                this.loadError = 'No se pudo cargar el historial de movimientos.';
                this.cdr.detectChanges();
            }
        });
    }

    filterChanged(): void { this.page = 0; this.loadHistory(); }

    changePage(page: number): void {
        if (this.isLoading || page < 0 || (page > this.page && !this.hasNext)) return;
        this.page = page;
        this.loadHistory();
    }

    goBack() {
        this.router.navigate(['/inventory']);
    }
}
