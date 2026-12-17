import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { InventoryService, InventoryMovement } from '../inventory.service';
import { SharedModule } from '../../../theme/shared/shared.module';

@Component({
    selector: 'app-inventory-history',
    templateUrl: './inventory-history.component.html',
    styleUrls: ['./inventory-history.component.scss'],
    standalone: true,
    imports: [CommonModule, SharedModule, RouterModule]
})
export class InventoryHistoryComponent implements OnInit {
    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private inventoryService = inject(InventoryService);

    movements: InventoryMovement[] = [];
    isLoading = false;
    loadError = '';
    productId: string | null = null;
    branchId: string | null = null;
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
        this.inventoryService.getMovements(this.productId, this.branchId || undefined).subscribe({
            next: (data) => {
                if (requestId !== this.requestId) return;
                this.movements = data;
                this.isLoading = false;
            },
            error: () => {
                if (requestId !== this.requestId) return;
                this.isLoading = false;
                this.loadError = 'No se pudo cargar el historial de movimientos.';
            }
        });
    }

    goBack() {
        this.router.navigate(['/inventory']);
    }
}
