import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { HttpParams } from '@angular/common/http';
import { Subject } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import { ApiService } from '../../../core/services/api.service';
import { Branch } from '../../../core/services/branch.service';
import { Product } from '../../../core/services/product.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { InventoryMovement, InventoryService } from '../inventory.service';

interface InventoryMovementFormValue {
    product_id: string;
    variant_id?: string | null;
    branch_id: string;
    type: InventoryMovement['type'];
    quantity: number;
    reason?: string;
    reference_id?: string;
    destination_branch_id?: string | null;
}

@Component({
    selector: 'app-inventory-movement',
    templateUrl: './inventory-movement.component.html',
    styleUrls: ['./inventory-movement.component.scss'],
    standalone: true,
    imports: [PanelHeaderComponent, CommonModule, ReactiveFormsModule, SharedModule]
})
export class InventoryMovementComponent implements OnInit {
    private fb = inject(FormBuilder);
    private api = inject(ApiService);
    private inventoryService = inject(InventoryService);
    private swal = inject(SweetAlertService);
    private router = inject(Router);
    private cdr = inject(ChangeDetectorRef);
    private destroyRef = inject(DestroyRef);

    movementForm: FormGroup;
    products: Product[] = [];
    branches: Branch[] = [];
    filteredBranches: Branch[] = [];
    isLoading = false;
    branchesLoading = false;
    productsLoaded = false;
    branchesLoaded = false;
    productLoadError = '';
    branchLoadError = '';
    private productRequestId = 0;
    isSubmitting = false;
    productSearchInput$ = new Subject<string>();
    private currentProductSearch = '';

    constructor() {
        this.movementForm = this.fb.group({
            product_id: ['', Validators.required],
            variant_id: [null],
            branch_id: ['', Validators.required],
            type: ['IN', Validators.required],
            quantity: [1, Validators.required],
            reason: [''],
            reference_id: [''],
            destination_branch_id: [null]
        });

        this.movementForm.get('type')?.valueChanges.subscribe((value: InventoryMovement['type']) => {
            const destinationControl = this.movementForm.get('destination_branch_id');
            if (value === 'TRF') {
                destinationControl?.setValidators([Validators.required]);
            } else {
                destinationControl?.clearValidators();
                this.movementForm.patchValue({ destination_branch_id: null });
            }
            destinationControl?.updateValueAndValidity();
        });
        this.movementForm.get('branch_id')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe((value: string) => this.updateFilteredBranches(value));
        this.movementForm.get('product_id')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.movementForm.patchValue({ variant_id: null }, { emitEvent: false }));
    }

    ngOnInit(): void {
        this.loadProducts();
        this.loadBranches();

        this.productSearchInput$
            .pipe(debounceTime(400), distinctUntilChanged(), takeUntilDestroyed(this.destroyRef))
            .subscribe((term) => this.loadProducts(term));
    }

    onSearch(event: { term: string; items: unknown[] }) {
        void event.items;
        if (event.term) {
            this.productSearchInput$.next(event.term);
        }
    }

    get selectedProduct(): Product | undefined {
        const productId = this.movementForm.get('product_id')?.value as string;
        return this.products.find((product) => product.id === productId);
    }

    get quantityValid(): boolean {
        const value = Number(this.movementForm.get('quantity')?.value);
        return Number.isFinite(value) && (this.movementForm.get('type')?.value === 'ADJ' ? value !== 0 : value > 0);
    }

    loadProducts(search = this.currentProductSearch) {
        this.currentProductSearch = search;
        const requestId = ++this.productRequestId;
        this.isLoading = true;
        this.productLoadError = '';
        let params = new HttpParams();
        if (search) {
            params = params.set('search', search);
        }

        this.api.get<Product[]>('/products', params, true).subscribe({
            next: (data) => {
                if (requestId !== this.productRequestId) return;
                const selected = this.selectedProduct;
                this.products = selected && !data.some(product => product.id === selected.id) ? [selected, ...data] : data;
                this.productsLoaded = true;
                const currentProductId = this.movementForm.get('product_id')?.value as string;
                if (currentProductId && !this.products.some((product) => product.id === currentProductId)) {
                    this.movementForm.patchValue({ product_id: '', variant_id: null });
                }
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (requestId !== this.productRequestId) return;
                this.isLoading = false;
                this.productLoadError = 'No se pudo cargar el catálogo para registrar el movimiento.';
                this.cdr.detectChanges();
            }
        });
    }

    loadBranches() {
        this.branchesLoading = true;
        this.branchLoadError = '';
        this.api.get<Branch[]>('/branches', undefined, true).subscribe({
            next: (data) => {
                this.branches = data;
                this.branchesLoaded = true;
                this.branchesLoading = false;
                if (data.length === 1) {
                    this.movementForm.patchValue({ branch_id: data[0].id });
                }

                const currentBranchId = this.movementForm.get('branch_id')?.value as string;
                if (currentBranchId) {
                    this.updateFilteredBranches(currentBranchId);
                }
                this.cdr.detectChanges();
            },
            error: (error: unknown) => {
                console.error('Error loading branches', error);
                this.branchesLoading = false;
                this.branchLoadError = 'No se pudieron cargar las sucursales.';
                this.cdr.detectChanges();
            }
        });

    }

    updateFilteredBranches(sourceId: string) {
        this.filteredBranches = sourceId ? this.branches.filter((b) => b.id !== sourceId) : [];
        const currentDestinationId = this.movementForm.get('destination_branch_id')?.value as string | null;
        if (currentDestinationId === sourceId) {
            this.movementForm.patchValue({ destination_branch_id: null });
        }
    }

    onSubmit() {
        if (this.isSubmitting || !this.quantityValid) return;
        if (!this.productsLoaded || !this.branchesLoaded || this.productLoadError || this.branchLoadError) return;
        if (this.selectedProduct?.variants?.length && !this.movementForm.get('variant_id')?.value) {
            this.swal.error('Variante requerida', 'Selecciona el color, talla o medida que vas a mover.');
            return;
        }
        if (!this.movementForm.valid) return;

        this.isSubmitting = true;
        const payload = this.movementForm.value as InventoryMovementFormValue;
        this.inventoryService.createMovement(payload).subscribe({
            next: (result) => {
                this.isSubmitting = false;
                this.movementForm.markAsPristine();
                const typeLabels: Record<InventoryMovement['type'], string> = {
                    IN: 'Entrada',
                    OUT: 'Salida',
                    ADJ: 'Ajuste',
                    TRF: 'Transferencia',
                    RESERVE: 'Reserva',
                    RELEASE: 'Liberación'
                };
                const movementTypeName = typeLabels[payload.type];

                let message = `${movementTypeName} de ${payload.quantity} unidades registrada.`;
                if (payload.type !== 'TRF') {
                    message += `\nStock anterior: ${result.previous_stock} -> Nuevo stock: ${result.new_stock}`;
                } else {
                    message += '\nTransferencia enviada exitosamente.';
                }

                this.swal.success('Movimiento Registrado', message);
                this.router.navigate(['/inventory']);
            },
            error: (err: { error?: { detail?: string } }) => {
                this.isSubmitting = false;
                const detail = err?.error?.detail || 'No se pudo registrar el movimiento.';
                this.swal.error('Error', detail);
                this.cdr.detectChanges();
            }
        });
    }

    cancel() {
        this.router.navigate(['/inventory']);
    }

    hasUnsavedChanges(): boolean { return this.movementForm.dirty; }
}
