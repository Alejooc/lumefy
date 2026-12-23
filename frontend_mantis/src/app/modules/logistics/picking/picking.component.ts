import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { Sale, SaleItem, SaleService } from '../../../core/services/sale.service';
import { LogisticsService } from '../logistics.service';

@Component({
    selector: 'app-picking',
    standalone: true,
    imports: [CommonModule, RouterModule, FormsModule],
    templateUrl: './picking.component.html'
})
export class PickingComponent implements OnInit {
    saleId: string | null = null;
    sale: Sale | null = null;
    loading = false;
    loadError = '';

    get physicalItems(): SaleItem[] {
        return (this.sale?.items || []).filter(item => item.product?.product_type !== 'SERVICE');
    }

    get requestedUnits(): number {
        return this.physicalItems.reduce((total, item) => total + Number(item.quantity || 0), 0);
    }

    get preparedUnits(): number {
        return this.physicalItems.reduce((total, item) => total + Math.min(Number(item.quantity_picked || 0), Number(item.quantity || 0)), 0);
    }

    get missingUnits(): number {
        return Math.max(0, this.requestedUnits - this.preparedUnits);
    }

    get canFinishPicking(): boolean {
        return !!this.sale && this.missingUnits === 0;
    }

    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private saleService = inject(SaleService);
    private logisticsService = inject(LogisticsService);
    private cdr = inject(ChangeDetectorRef);

    ngOnInit() {
        this.saleId = this.route.snapshot.paramMap.get('id');
        if (this.saleId) this.loadSale();
    }

    loadSale() {
        if (!this.saleId) return;
        this.loading = true;
        this.loadError = '';
        this.saleService.getSale(this.saleId).subscribe({
            next: (data) => {
                this.sale = data;
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.loading = false;
                this.loadError = 'No se pudo cargar la venta para preparar el pedido.';
                this.cdr.detectChanges();
            }
        });
    }

    updatePickedQuantity(item: SaleItem, quantity: number) {
        if (quantity < 0) return;
        if (quantity > item.quantity) {
            Swal.fire('Error', 'No puedes pickear mas de lo ordenado', 'warning');
            return;
        }

        this.logisticsService
            .updatePickingItem({
                sale_item_id: item.id || '',
                quantity_picked: quantity
            })
            .subscribe({
                next: () => {
                    item.quantity_picked = quantity;
                    this.cdr.detectChanges();
                },
                error: () => {
                    Swal.fire('Error', 'No se pudo actualizar', 'error');
                    this.cdr.detectChanges();
                }
            });
    }

    finishPicking() {
        if (!this.saleId || !this.sale || !this.canFinishPicking) return;

        Swal.fire({
            title: 'Finalizar preparación',
            text: 'Todas las unidades están preparadas. ¿Pasar el pedido a empaque?',
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Sí, finalizar'
        }).then((result) => {
            if (!result.isConfirmed) return;
            this.saleService.updateStatus(this.saleId as string, 'PACKING').subscribe({
                next: () => {
                    this.cdr.detectChanges();
                    Swal.fire('Éxito', 'Preparación finalizada', 'success').then(() => {
                        this.router.navigate(['/logistics/packing', this.saleId]);
                    });
                },
                error: () => {
                    this.cdr.detectChanges();
                    Swal.fire('Error', 'No se pudo actualizar estado', 'error');
                }
            });
        });
    }
}
