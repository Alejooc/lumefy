import { PanelFormDirective } from '../../../theme/shared/components/panel-form.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelSectionDirective } from '../../../theme/shared/components/panel-layout.directives';
import { ChangeDetectorRef, Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';

import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { SupplierService } from '../../../core/services/supplier.service';
import { PriceListService, PriceList } from '../../../core/services/pricelist.service';
import Swal from 'src/app/theme/shared/services/panel-alert';

@Component({
    selector: 'app-supplier-form',
    standalone: true,
    imports: [PanelFormDirective, PanelActionDirective, PanelHeaderComponent, PanelSectionDirective, ReactiveFormsModule, RouterModule],
    templateUrl: './supplier-form.component.html',
    styleUrls: ['./supplier-form.component.scss']
})
export class SupplierFormComponent implements OnInit, OnDestroy {
    supplierForm: FormGroup;
    priceLists: PriceList[] = [];
    isEditMode = false;
    supplierId: string | null = null;
    loading = false;
    error = '';
    saveError = '';
    loadingPriceLists = false;
    private priceListsLoaded = false;
    private loadingSelectedPrice = false;
    loadingSupplier = false;
    priceListError = '';
    private requestId = 0;
    private priceRequestId = 0;
    private cdr = inject(ChangeDetectorRef);

    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private fb = inject(FormBuilder);
    private supplierService = inject(SupplierService);
    private priceListService = inject(PriceListService);

    get isSaving(): boolean { return this.loading; }
    hasUnsavedChanges(): boolean { return this.supplierForm.dirty; }
    @HostListener('window:beforeunload', ['$event'])
    protectDraft(event: BeforeUnloadEvent): void {
        if (this.hasUnsavedChanges() || this.loading) { event.preventDefault(); event.returnValue = ''; }
    }

    constructor() {
        this.supplierForm = this.fb.group({
            name: ['', Validators.required],
            email: ['', [Validators.email]],
            phone: [''],
            address: [''],
            tax_id: [''],
            price_list_id: [null]
        });
    }

    ngOnInit() {
        this.loadPriceLists();
        this.route.paramMap.subscribe(params => {
            this.supplierId = params.get('id');
            if (this.supplierId) {
                this.isEditMode = true;
                this.loadSupplier(this.supplierId);
            }
        });
    }

    loadPriceLists() {
        const request = ++this.priceRequestId;
        this.loadingPriceLists = true;
        this.priceListsLoaded = false;
        this.loadingSelectedPrice = false;
        this.priceListError = '';
        this.priceListService.getPriceLists('PURCHASE', true).subscribe({
            next: data => {
                if (request !== this.priceRequestId) return;
                this.priceLists = data; this.loadingPriceLists = false; this.priceListsLoaded = true;
                this.ensureSelectedPriceList(); this.cdr.markForCheck();
            },
            error: () => {
                if (request !== this.priceRequestId) return;
                this.loadingPriceLists = false;
                this.priceListError = 'No se pudieron cargar las listas de costos.';
                this.cdr.markForCheck();
            }
        });
    }

    private ensureSelectedPriceList(): void {
        const id = this.supplierForm.get('price_list_id')?.value;
        if (!id || !this.priceListsLoaded || this.loadingSelectedPrice || this.priceLists.some(p => p.id === id)) return;
        const request = this.priceRequestId;
        this.loadingSelectedPrice = true;
        this.priceListService.getPriceList(id, true).subscribe({
            next: list => {
                if (request !== this.priceRequestId) return;
                this.loadingSelectedPrice = false;
                if (this.supplierForm.get('price_list_id')?.value === id) this.priceLists = [list, ...this.priceLists];
                this.cdr.markForCheck();
            },
            error: () => {
                if (request !== this.priceRequestId) return;
                this.loadingSelectedPrice = false;
                this.priceListError = 'No se pudo recuperar la lista de costos asignada.';
                this.cdr.markForCheck();
            }
        });
    }

    get loadingCosts(): boolean { return this.loadingPriceLists || this.loadingSelectedPrice; }
    ngOnDestroy(): void { this.requestId++; this.priceRequestId++; }

    loadSupplier(id: string) {
        const request = ++this.requestId;
        this.loadingSupplier = true;
        this.error = '';
        this.supplierService.getSupplier(id).subscribe({
            next: supplier => {
                if (request !== this.requestId) return;
                this.supplierForm.patchValue(supplier);
                this.loadingSupplier = false;
                this.ensureSelectedPriceList();
                this.cdr.markForCheck();
            },
            error: () => {
                if (request !== this.requestId) return;
                this.loadingSupplier = false;
                this.error = 'No se pudo cargar el proveedor.';
                this.cdr.markForCheck();
            }
        });
    }

    onSubmit() {
        if (this.loading || this.loadingSupplier || this.error || this.loadingCosts || this.priceListError) return;
        if (this.supplierForm.invalid) { this.supplierForm.markAllAsTouched(); return; }

        this.loading = true;
        this.saveError = '';
        const supplierData = this.supplierForm.value;

        if (this.isEditMode && this.supplierId) {
            this.supplierService.updateSupplier(this.supplierId, supplierData).subscribe({
                next: () => {
                    this.loading = false;
                    this.supplierForm.markAsPristine();
                    Swal.fire('Actualizado', 'Proveedor actualizado correctamente.', 'success').then(() => {
                        this.router.navigate(['/purchasing/suppliers']);
                    });
                },
                error: (err) => {
                    this.loading = false;
                    this.saveError = typeof err.error?.detail === 'string' ? err.error.detail : 'No se pudo actualizar el proveedor. Tus datos se conservaron.';
                    this.cdr.markForCheck();
                }
            });
        } else {
            this.supplierService.createSupplier(supplierData).subscribe({
                next: () => {
                    this.loading = false;
                    this.supplierForm.markAsPristine();
                    Swal.fire('Creado', 'Proveedor creado correctamente.', 'success').then(() => {
                        this.router.navigate(['/purchasing/suppliers']);
                    });
                },
                error: (err) => {
                    this.loading = false;
                    this.saveError = typeof err.error?.detail === 'string' ? err.error.detail : 'No se pudo crear el proveedor. Tus datos se conservaron.';
                    this.cdr.markForCheck();
                }
            });
        }
    }
}
