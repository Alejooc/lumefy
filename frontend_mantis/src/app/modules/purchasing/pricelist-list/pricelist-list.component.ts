import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, DestroyRef, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { catchError, of, Subject, switchMap } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterModule } from '@angular/router';
import { PriceListService, PriceList } from '../../../core/services/pricelist.service';

@Component({
    selector: 'app-pricelist-list',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, RouterModule, FormsModule],
    templateUrl: './pricelist-list.component.html',
    styleUrls: ['./pricelist-list.component.scss']
})
export class PriceListListComponent implements OnInit {
    private priceListService = inject(PriceListService);
    private cdr = inject(ChangeDetectorRef);
    priceLists: PriceList[] = [];
    loading = false;
    loadError = '';
    search = '';
    type = '';
    page = 0;
    readonly pageSize = 25;
    hasNext = false;
    private readonly destroyRef = inject(DestroyRef);
    private readonly requests = new Subject<void>();

    ngOnInit() {
        this.requests.pipe(
            switchMap(() => this.priceListService.searchPriceLists(this.search, this.type, this.page * this.pageSize, this.pageSize + 1)
                .pipe(catchError(() => {
                    this.loadError = 'No se pudieron cargar las listas de precios.';
                    return of(null);
                }))),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe(data => {
            this.priceLists = data?.slice(0, this.pageSize) ?? [];
            this.hasNext = (data?.length ?? 0) > this.pageSize;
            this.loading = false;
            this.cdr.markForCheck();
        });
        this.loadPriceLists();
    }

    loadPriceLists() {
        this.loading = true;
        this.loadError = '';
        this.requests.next();
    }

    filter() {
        this.page = 0;
        this.loadPriceLists();
    }

    changePage(delta: number) {
        if (this.page + delta < 0 || (delta > 0 && !this.hasNext)) return;
        this.page += delta;
        this.loadPriceLists();
    }
}
