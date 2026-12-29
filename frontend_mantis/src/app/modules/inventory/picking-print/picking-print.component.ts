import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute } from '@angular/router';
import { SaleService, Sale, SaleItem } from '../../../core/services/sale.service';
import { InventoryService } from '../inventory.service';
import { switchMap, from, of, mergeMap, toArray, catchError, map } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { formatCompanyDate } from '../../../core/utils/company-date';

@Component({
    selector: 'app-picking-print',
    standalone: true,
    imports: [PanelActionDirective, PanelHeaderComponent, CommonModule],
    templateUrl: './picking-print.component.html',
    styles: [`
        @media print {
            .no-print { display: none !important; }
            .print-container { width: 100%; max-width: none; }
            .table-scroll { overflow: visible; }
            body { background: white; }
        }
        .print-container {
            font-family: 'Inter', sans-serif;
            max-width: 800px;
            margin: 0 auto;
            background: white;
            padding: 40px;
            color: #333;
        }
        h2 { border-bottom: 2px solid #eee; padding-bottom: 10px; margin-bottom: 20px; }
        .meta-info { display: flex; justify-content: space-between; margin-bottom: 30px; }
        .meta-box { width: 48%; }
        @media screen and (max-width: 767px) {
            .print-container { padding: 1rem; overflow-wrap: anywhere; }
            .meta-info, .footer > div { flex-wrap: wrap; gap: 1rem; }
            .meta-box { width: 100%; }
            .print-container h2 { font-size: 1.25rem; }
            .table-scroll table { min-width: 650px; overflow-wrap: normal; }
            .print-container .scroll-hint { display: block; }
        }
        .table-scroll { overflow-x: auto; }
        .scroll-hint { display: none; }
        .delivery-notes { border: 1px solid #eee; min-height: 80px; width: min(400px, 100%); padding: 10px; }
        table { width: 100%; border-collapse: collapse; margin-bottom: 30px; }
        th, td { padding: 10px; text-align: left; border-bottom: 1px solid #ddd; }
        th { font-weight: 600; text-transform: uppercase; font-size: 0.85rem; color: #555; }
        .footer { margin-top: 50px; font-size: 0.9rem; border-top: 1px solid #eee; padding-top: 20px; }
        .sign-box { border: 1px solid #ccc; height: 60px; width: 200px; margin-top: 10px; }
    `]
})
export class PickingPrintComponent implements OnInit {
    sale: Sale | null = null;
    itemsWithLocation: Array<SaleItem & { location: string; stock: number | null }> = [];
    loading = false;
    error = '';
    saleId = '';
    private request = 0;
    currentDate = new Date();

    private route = inject(ActivatedRoute);
    private saleService = inject(SaleService);
    private inventoryService = inject(InventoryService);
    private auth = inject(AuthService);

    formatCompanyTimestamp(value: string | Date | null | undefined): string {
        return formatCompanyDate(value, this.auth.currentCompanyValue?.timezone || 'America/Bogota');
    }

    ngOnInit() {
        this.route.paramMap.subscribe(params => {
            const id = params.get('id');
            if (id) this.loadData(id);
        });
    }

    loadData(id: string) {
        const request = ++this.request;
        this.saleId = id;
        this.error = '';
        this.sale = null;
        this.itemsWithLocation = [];
        this.loading = true;
        this.saleService.getSale(id).pipe(
            switchMap(sale => {
                if (request !== this.request) return of([]);
                this.sale = sale;
                if (!sale.items || sale.items.length === 0) return of([]);

                const products = [...new Set(sale.items.map(item => item.product_id))];
                return from(products).pipe(
                    mergeMap(product => this.inventoryService.getInventory(sale.branch_id, product, undefined, true).pipe(
                        map(records => ({ product, records })),
                        catchError(() => of({ product, records: null }))
                    ), 6),
                    toArray(),
                    map(results => sale.items!.map(item => {
                        const records = results.find(r => r.product === item.product_id)?.records;
                        const matches = records?.filter(r => r.branch_id === sale.branch_id &&
                            (r.variant_id || null) === (item.variant_id || null));
                        const locations = [...new Set(matches?.map(r => r.location).filter((v): v is string => !!v) || [])];
                        return { ...item, location: locations.join(', ') || 'Sin ubicación registrada',
                            stock: matches?.length ? matches.reduce((sum, r) => sum + Number(r.quantity), 0) : null };
                    }))
                );
            })
        ).subscribe({
            next: (items) => {
                if (request !== this.request) return;
                this.itemsWithLocation = items;
                this.loading = false;
            },
            error: () => {
                if (request !== this.request) return;
                this.loading = false;
                this.error = 'No se pudo cargar la lista de preparación.';
            }
        });
    }

    print() {
        window.print();
    }
}
