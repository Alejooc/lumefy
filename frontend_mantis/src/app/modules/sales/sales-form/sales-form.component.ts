import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormArray, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { SalePayload, SaleService } from '../../../core/services/sale.service';
import { ProductService, Product } from '../../../core/services/product.service';
import { BranchService, Branch } from '../../../core/services/branch.service';
import { ClientService } from '../../clients/client.service';
import { Client } from '../../clients/client.model';
import { SharedModule } from '../../../theme/shared/shared.module';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import Swal from 'sweetalert2';

@Component({
    selector: 'app-sales-form',
    standalone: true,
    imports: [CommonModule, ReactiveFormsModule, RouterModule, SharedModule, RequestFeedbackComponent],
    templateUrl: './sales-form.component.html',
    styles: [`
        .total-section { font-size: 1.2rem; font-weight: bold; }
        .item-row { border-bottom: 1px solid #eee; padding-bottom: 8px; margin-bottom: 8px; }
        .item-row:last-child { border-bottom: none; }
        @media (max-width: 575.98px) {
            .table-responsive { overflow: visible; }
            .table-responsive table, .table-responsive tbody { display: block; width: 100%; }
            .table-responsive thead { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
            .table-responsive tbody tr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .25rem; margin-bottom: .75rem; padding: .5rem; border: 1px solid #dee2e6; border-radius: .375rem; }
            .table-responsive tbody td { display: grid; align-content: start; gap: .25rem; min-width: 0; padding: .375rem; border: 0; text-align: left !important; }
            .table-responsive tbody td::before { content: attr(data-label); color: #6c757d; font-size: .7rem; font-weight: 600; }
            .table-responsive tbody td:first-child, .table-responsive tbody td:nth-child(5), .table-responsive tbody td:last-child { grid-column: 1 / -1; }
            .table-responsive tbody td:last-child { justify-items: end; }
        }
    `]
})
export class SalesFormComponent implements OnInit {
    private readonly auth = inject(AuthService);
    private readonly permissions = inject(PermissionService);
    readonly currencyCode = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';
    saleForm: FormGroup;
    products: Product[] = [];
    branches: Branch[] = [];
    clients: Client[] = [];
    loading = false;
    error = '';
    catalogErrors: string[] = [];
    clientCatalogError = '';
    catalogsLoading = false;
    catalogsLoaded = false;
    private catalogsPending = 0;
    isEditMode = false;
    saleId: string | null = null;
    saleLoaded = true;
    saleLoadError = '';
    isQuote = false;

    paymentMethods = [
        { value: 'CASH', label: 'Efectivo' },
        { value: 'CARD', label: 'Tarjeta' },
        { value: 'TRANSFER', label: 'Transferencia' },
        { value: 'CREDIT', label: 'Crédito' },
        { value: 'MIXED', label: 'Mixto' }
    ];

    private fb = inject(FormBuilder);
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private saleService = inject(SaleService);
    private productService = inject(ProductService);
    private branchService = inject(BranchService);
    private clientService = inject(ClientService);
    private cdr = inject(ChangeDetectorRef);

    constructor() {
        this.saleForm = this.fb.group({
            branch_id: ['', Validators.required],
            client_id: [null],
            status: ['DRAFT'],
            valid_until: [null],
            payment_method: ['CASH'],
            notes: [''],
            shipping_address: [''],
            items: this.fb.array([])
        });
    }

    get items() {
        return this.saleForm.get('items') as FormArray;
    }

    get canManageClients(): boolean {
        return this.permissions.hasPermission('manage_clients');
    }

    ngOnInit() {
        const url = this.router.url;
        if (url.includes('quote')) {
            this.isQuote = true;
            this.saleForm.patchValue({ status: 'QUOTE' });
        }

        this.loadDependencies();

        this.route.paramMap.subscribe(params => {
            const id = params.get('id');
            if (id) {
                this.isEditMode = true;
                this.saleId = id;
                this.saleLoaded = false;
                this.loadSale(id);
            } else {
                this.addItem();
            }
        });
    }

    loadDependencies() {
        this.error = '';
        this.catalogsLoading = true;
        this.catalogsLoaded = false;
        this.catalogErrors = [];
        this.catalogsPending = 2;
        const settle = (errorMessage?: string) => {
            if (errorMessage) this.catalogErrors.push(errorMessage);
            this.catalogsPending -= 1;
            if (this.catalogsPending === 0) {
                this.catalogsLoading = false;
                this.catalogsLoaded = this.catalogErrors.length === 0;
                if (this.catalogsLoaded) this.error = '';
                this.cdr.detectChanges();
            }
        };
        this.productService.getProducts().subscribe({
            next: data => { this.products = data; settle(); },
            error: () => settle('No se pudo cargar el catálogo de productos.')
        });
        this.branchService.getBranches().subscribe({
            next: data => {
                this.branches = data;
                if (data.length === 1) {
                    this.saleForm.patchValue({ branch_id: data[0].id });
                }
                settle();
            },
            error: () => settle('No se pudieron cargar las sucursales.')
        });
        if (this.canManageClients) this.loadClients();
    }

    loadClients(): void {
        this.clientCatalogError = '';
        this.clientService.getClients().subscribe({
            next: data => { this.clients = data; this.cdr.detectChanges(); },
            error: () => {
                this.clientCatalogError = 'No se pudieron cargar los clientes. Puedes registrar la venta sin asignar uno.';
                this.cdr.detectChanges();
            }
        });
    }

    loadSale(id: string) {
        this.loading = true;
        this.error = '';
        this.saleLoadError = '';
        this.saleService.getSale(id).subscribe({
            next: (sale) => {
                this.saleForm.patchValue({
                    branch_id: sale.branch_id,
                    client_id: sale.client_id || null,
                    status: sale.status,
                    valid_until: sale.valid_until ? sale.valid_until.split('T')[0] : null,
                    payment_method: sale.payment_method || 'CASH',
                    notes: sale.notes || '',
                    shipping_address: sale.shipping_address || ''
                });

                if (sale.items) {
                    sale.items.forEach(item => {
                        this.items.push(this.fb.group({
                            product_id: [item.product_id, Validators.required],
                            quantity: [item.quantity, [Validators.required, Validators.min(0.01)]],
                            price: [item.price, [Validators.required, Validators.min(0)]],
                            discount: [item.discount || 0, [Validators.min(0)]]
                        }));
                    });
                }

                this.loading = false;
                this.saleLoaded = true;
                if (sale.status === 'QUOTE') this.isQuote = true;
                this.cdr.detectChanges();
            },
            error: () => {
                this.loading = false;
                this.saleLoaded = false;
                this.saleLoadError = 'No se pudo cargar la venta existente.';
                this.error = 'Error al cargar la venta';
                this.cdr.detectChanges();
            }
        });
    }

    addItem() {
        const item = this.fb.group({
            product_id: ['', Validators.required],
            quantity: [1, [Validators.required, Validators.min(0.01)]],
            price: [0, [Validators.required, Validators.min(0)]],
            discount: [0, [Validators.min(0)]]
        });

        // Auto-fill price when product selected
        item.get('product_id')?.valueChanges.subscribe(prodId => {
            const product = this.products.find(p => p.id === prodId);
            if (product) {
                item.patchValue({ price: product.price }, { emitEvent: false });
                this.cdr.detectChanges();
            }
        });

        this.items.push(item);
    }

    removeItem(index: number) {
        this.items.removeAt(index);
    }

    getItemSubtotal(index: number): number {
        const item = this.items.at(index);
        const qty = item.get('quantity')?.value || 0;
        const price = item.get('price')?.value || 0;
        const discount = item.get('discount')?.value || 0;
        return (qty * price) - discount;
    }

    get subtotal(): number {
        let total = 0;
        for (let i = 0; i < this.items.length; i++) {
            total += this.getItemSubtotal(i);
        }
        return total;
    }

    get totalAmount(): number {
        return this.subtotal; // In future: + tax + shipping - discounts
    }

    onSubmit() {
        if (!this.catalogsLoaded) {
            this.error = 'No se puede guardar hasta que se carguen correctamente productos y sucursales.';
            return;
        }
        if (this.isEditMode && !this.saleLoaded) return;
        if (this.saleForm.invalid) {
            // Mark all fields as touched to show validation errors
            this.saleForm.markAllAsTouched();
            Swal.fire('Campos Incompletos', 'Por favor complete los campos requeridos.', 'warning');
            return;
        }

        if (this.items.length === 0) {
            Swal.fire('Sin Productos', 'Debe agregar al menos un producto.', 'warning');
            return;
        }

        this.loading = true;
        const formValue = this.saleForm.value;
        const items = formValue.items.map((item: { product_id: string; quantity: number; price: number; discount: number }) => ({
            product_id: item.product_id,
            quantity: Number(item.quantity),
            price: Number(item.price),
            discount: Number(item.discount) || 0
        }));
        const subtotal = items.reduce((acc, item) => acc + (item.quantity * item.price), 0);
        const discount = items.reduce((acc, item) => acc + item.discount, 0);
        const tax = 0;
        const shippingCost = 0;
        const total = subtotal - discount + tax + shippingCost;

        // Build clean payload - sanitize empty strings to null
        const payload: SalePayload & { payments: unknown[] } = {
            branch_id: formValue.branch_id,
            status: formValue.status || 'DRAFT',
            subtotal,
            tax,
            discount,
            shipping_cost: shippingCost,
            total,
            payment_method: formValue.payment_method || null,
            notes: formValue.notes || null,
            shipping_address: formValue.shipping_address || null,
            valid_until: formValue.valid_until || null,
            client_id: formValue.client_id || null,
            items,
            payments: []
        };

        if (this.isEditMode && this.saleId) {
            this.saleService.updateSale(this.saleId, payload).subscribe({
                next: () => {
                    this.loading = false;
                    Swal.fire('Actualizado', 'Venta actualizada con éxito.', 'success').then(() => {
                        this.router.navigate(['/sales']);
                    });
                },
                error: (err) => {
                    this.loading = false;
                    const detail = err?.error?.detail || 'Error al actualizar la venta.';
                    Swal.fire('Error', detail, 'error');
                    this.cdr.detectChanges();
                }
            });
        } else {
            this.saleService.createSale(payload).subscribe({
                next: () => {
                    this.loading = false;
                    Swal.fire(
                        'Creado',
                        this.isQuote ? 'Cotización creada con éxito.' : 'Orden de venta creada con éxito.',
                        'success'
                    ).then(() => {
                        this.router.navigate(['/sales']);
                    });
                },
                error: (err) => {
                    this.loading = false;
                    const detail = err?.error?.detail || 'Error al crear la venta.';
                    Swal.fire('Error', detail, 'error');
                    this.cdr.detectChanges();
                }
            });
        }
    }
}
