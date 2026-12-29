import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { Component, OnInit, inject, ChangeDetectorRef, DestroyRef, HostListener, ViewChildren, QueryList } from '@angular/core';
import { NgSelectComponent } from '@ng-select/ng-select';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, map, of, switchMap, timer } from 'rxjs';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormBuilder, FormGroup, FormArray, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { SaleItem, SalePayload, SaleService } from '../../../core/services/sale.service';
import { ProductService, Product, productImageUrl } from '../../../core/services/product.service';
import { BranchService, Branch } from '../../../core/services/branch.service';
import { ClientService } from '../../clients/client.service';
import { Client } from '../../clients/client.model';
import { SharedModule } from '../../../theme/shared/shared.module';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelFormActionsDirective } from '../../../theme/shared/components/panel-layout.directives';
import { salesReturnUrl } from '../sales-return-url';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import Swal from 'src/app/theme/shared/services/panel-alert';

export interface SaleOption {
    product_id: string;
    variant_id: string | null;
    name: string;
    sku?: string;
    barcode?: string;
    price: number;
    image_url?: string;
    imageFailed?: boolean;
}

export function saleOptions(products: Product[], term = ''): SaleOption[] {
    const query = term.trim().toLowerCase();
    const matches = (value?: string) => value?.toLowerCase().includes(query);
    const options: SaleOption[] = [];
    for (const product of products) {
        if (!product.id || product.sale_ok === false || product.is_active === false) continue;
        const parentMatches = !query || [product.name, product.sku, product.barcode, product.internal_reference].some(matches);
        if (!product.variants?.length) {
            options.push({ product_id: product.id, variant_id: null, name: product.name,
                sku: product.sku, barcode: product.barcode, price: Number(product.price),
                image_url: productImageUrl(product.image_url || product.images?.[0]?.image_url) });
            continue;
        }
        for (const variant of product.variants) {
            if (!parentMatches && ![variant.name, variant.sku, variant.barcode].some(matches)) continue;
            options.push({ product_id: product.id, variant_id: variant.id,
                name: [product.name, variant.name].filter(Boolean).join(' · '),
                sku: variant.sku || product.sku, barcode: variant.barcode || product.barcode,
                price: variant.price ?? Number(product.price) + Number(variant.price_extra || 0),
                image_url: productImageUrl(product.image_url || product.images?.[0]?.image_url) });
        }
    }
    return options.sort((a, b) => Number([b.sku, b.barcode].some(v => v?.toLowerCase() === query))
        - Number([a.sku, a.barcode].some(v => v?.toLowerCase() === query)));
}

@Component({
    selector: 'app-sales-form',
    standalone: true,
    imports: [PanelTableDirective, CommonModule, ReactiveFormsModule, RouterModule, SharedModule, RequestFeedbackComponent, PanelHeaderComponent, PanelFormActionsDirective],
    templateUrl: './sales-form.component.html',
    styles: [`
        .sale-product-thumb, .sale-product-fallback { width: 2.5rem; height: 2.5rem; flex: 0 0 2.5rem; border-radius: .375rem; object-fit: cover; }
        .sale-product-fallback { display: inline-grid; place-items: center; background: #eef2f7; color: #475569; font-size: .75rem; }
        .sale-summary { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 1rem;
            background: var(--bs-body-bg, white); border-top: 1px solid var(--bs-border-color); padding: .75rem 0; }
        .sale-summary strong { margin-right: auto; overflow-wrap: anywhere; }
        @media (min-width: 576px) and (max-width: 991.98px) {
            .table-responsive { overflow: visible; }
            .table-responsive table, .table-responsive tbody { display: block; width: 100%; }
            .table-responsive thead { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
            .table-responsive tbody tr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .25rem; margin-bottom: .75rem; padding: .5rem; border: 1px solid #dee2e6; border-radius: .375rem; }
            .table-responsive tbody td { display: grid; align-content: start; gap: .25rem; min-width: 0; padding: .375rem; border: 0; text-align: left !important; }
            .table-responsive tbody td::before { content: attr(data-label); color: #6c757d; font-size: .75rem; font-weight: 600; }
            .table-responsive tbody td:first-child { grid-column: 1 / -1; }
            .table-responsive tbody td:nth-child(5) { overflow-wrap: anywhere; }
            .table-responsive tbody td:last-child { grid-column: 1 / -1; justify-items: end; padding-block: 0; }
            .table-responsive tbody td:last-child::before { display: none; }
        }
        @media (max-width: 575.98px) {
            .sale-summary { gap: .5rem; padding-bottom: max(.5rem, env(safe-area-inset-bottom)); }
            .sale-summary strong { flex-basis: 100%; }
            .sale-summary button { flex: 1; }
            .table-responsive { overflow: visible; }
            .table-responsive table, .table-responsive tbody { display: block; width: 100%; }
            .table-responsive thead { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
            .table-responsive tbody tr { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .25rem; margin-bottom: .75rem; padding: .5rem; border: 1px solid #dee2e6; border-radius: .375rem; }
            .table-responsive tbody td { display: grid; align-content: start; gap: .25rem; min-width: 0; padding: .375rem; border: 0; text-align: left !important; }
            .table-responsive tbody td::before { content: attr(data-label); color: #6c757d; font-size: .7rem; font-weight: 600; }
            .table-responsive tbody td:first-child { grid-column: 1 / -1; }
            .table-responsive tbody td:nth-child(5) { overflow-wrap: anywhere; }
            .table-responsive tbody td:last-child { grid-column: 1 / -1; justify-items: end; padding-block: 0; }
            .table-responsive tbody td:last-child::before { display: none; }
        }
    `]
})
export class SalesFormComponent implements OnInit {
    @ViewChildren('productSelect') private productSelects!: QueryList<NgSelectComponent>;

    // An appended dropdown keeps its original coordinates when the viewport changes.
    @HostListener('window:resize')
    closeProductDropdownsOnResize() {
        this.productSelects?.forEach(select => select.close());
    }
    private readonly auth = inject(AuthService);
    private readonly permissions = inject(PermissionService);
    readonly currencyCode = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';
    saleForm: FormGroup;
    private readonly destroyRef = inject(DestroyRef);
    readonly productTerms = new Subject<string>();
    readonly clientTerms = new Subject<string>();
    products: SaleOption[] = [];
    searching = false;
    searchFailed = false;
    loadingMoreProducts = false;
    private productTerm = '';
    private productSkip = 0;
    private productHasMore = false;
    searchingClients = false;
    loadingMoreClients = false;
    private clientTerm = '';
    private clientSkip = 0;
    private clientHasMore = false;
    creatingClient = false;
    clientOpen = false;
    clientError = '';
    scannerCode = '';
    scannerMessage = '';
    scanning = false;
    pricingLoading = false;
    pricingNotice = '';
    pricingError = '';
    effectivePriceListId: string | null = null;
    private pricingRequestId = 0;
    createOutcomeUnknown = false;
    private createRequestKey: string | null = null;
    private createRequestPayload: SalePayload | null = null;
    readonly sameOption = (a: SaleOption, b: SaleOption) =>
        a.product_id === b.product_id && a.variant_id === b.variant_id;

    private isUntouchedEmptyItem(item: AbstractControl): boolean {
        const value = item.getRawValue() as { selection?: SaleOption | null; quantity?: number; price?: number; discount?: number; manualPrice?: boolean };
        return value.selection == null && Number(value.quantity) === 1 && Number(value.price) === 0 &&
            Number(value.discount || 0) === 0 && value.manualPrice !== true;
    }
    productInitials(name: string): string {
        return name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toLocaleUpperCase() ?? '').join('');
    }

    scanProduct(event: KeyboardEvent): void {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        event.stopPropagation();
        const code = this.scannerCode.trim();
        if (!code || this.scanning || this.loading) return;
        this.scanning = true;
        this.scannerMessage = '';
        this.productService.getProducts(code, 0, 100).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: products => {
                const matches = saleOptions(products, code).filter(option =>
                    [option.sku, option.barcode].some(value => value?.trim().toLocaleLowerCase() === code.toLocaleLowerCase()));
                this.scanning = false;
                if (matches.length === 1) {
                    const option = matches[0];
                    const existing = this.items.controls.find(row => {
                        const current = row.get('selection')?.value as SaleOption | null;
                        return current && this.sameOption(current, option) && Number(row.get('price')?.value) === option.price &&
                            Number(row.get('discount')?.value || 0) === 0;
                    });
                    if (existing) existing.get('quantity')?.setValue(Number(existing.get('quantity')?.value || 0) + 1);
                    else {
                        const row = this.items.controls.find(candidate => this.isUntouchedEmptyItem(candidate));
                        if (!row) this.addItem();
                        const target = row || this.items.at(this.items.length - 1);
                        target.patchValue({ selection: option, quantity: 1, price: option.price, discount: 0 });
                    }
                    this.scannerMessage = `${option.name}: cantidad actualizada.`;
                    this.scannerCode = '';
                } else if (matches.length > 1) {
                    this.productTerms.next(code);
                    this.scannerMessage = 'El código coincide con varias variantes. Elige la correcta en la línea de producto.';
                } else {
                    this.scannerMessage = 'No se encontró ese código. Comprueba el código o busca el producto manualmente.';
                }
                this.cdr.detectChanges();
            },
            error: () => {
                this.scanning = false;
                this.scannerMessage = 'No se pudo consultar el código. Reintenta o busca el producto manualmente.';
                this.cdr.detectChanges();
            }
        });
    }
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
    private originalUpdatedAt?: string;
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
    readonly quickClient = this.fb.nonNullable.group({
        name: ['', [Validators.required, Validators.pattern(/.*\S.*\S.*/), Validators.maxLength(120)]],
        tax_id: ['', Validators.maxLength(30)],
        phone: ['', Validators.maxLength(25)],
        email: ['', Validators.email]
    });
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    get returnTo(): string { return salesReturnUrl(this.route.snapshot.queryParamMap.get('returnTo')); }
    private saleService = inject(SaleService);
    private productService = inject(ProductService);
    private branchService = inject(BranchService);
    private clientService = inject(ClientService);
    private cdr = inject(ChangeDetectorRef);

    constructor() {
        this.productTerms.pipe(
            switchMap(value => {
                const term = value?.trim() || '';
                this.productTerm = term;
                this.productSkip = 0;
                this.productHasMore = false;
                this.searching = true;
                this.searchFailed = false;
                this.products = [];
                return timer(term ? 200 : 0).pipe(
                    switchMap(() => this.productService.getProducts(term, 0, 100)),
                    map(products => ({ options: saleOptions(products, term), count: products.length })),
                    catchError(() => of(null))
                );
            }),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe(results => {
            this.searching = false;
            this.searchFailed = results === null;
            this.products = results?.options ?? [];
            this.productSkip = results?.count ?? 0;
            this.productHasMore = results?.count === 100;
            this.cdr.detectChanges();
        });
        this.clientTerms.pipe(
            switchMap(value => {
                const q = value?.trim() || '';
                this.clientTerm = q;
                this.clientSkip = 0;
                this.clientHasMore = false;
                this.searchingClients = true;
                this.clientCatalogError = '';
                return timer(q ? 200 : 0).pipe(
                    switchMap(() => this.clientService.getClients({ ...(q ? { q } : {}), skip: 0, limit: 100 })),
                    catchError(() => of(null))
                );
            }),
            takeUntilDestroyed(this.destroyRef)
        ).subscribe(data => {
            this.searchingClients = false;
            this.clients = data ?? [];
            this.clientSkip = data?.length ?? 0;
            this.clientHasMore = (data?.length ?? 0) === 100;
            if (!data) this.clientCatalogError = 'No se pudieron consultar los clientes.';
            this.cdr.detectChanges();
        });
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
        this.saleForm.get('branch_id')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.refreshInventoryAvailability());
        this.saleForm.get('client_id')?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.refreshEffectivePrices());
    }

    get items() {
        return this.saleForm.get('items') as FormArray;
    }

    get canManageClients(): boolean {
        return this.permissions.hasPermission('manage_clients');
    }

    @HostListener('window:beforeunload', ['$event'])
    warnBeforeUnload(event: BeforeUnloadEvent): void {
        if (!this.saleForm?.dirty && !this.loading && !this.createOutcomeUnknown) return;
        event.preventDefault();
        event.returnValue = '';
    }

    async canDeactivate(): Promise<boolean> {
        if (this.createOutcomeUnknown) {
            this.error = 'Reintenta el mismo guardado antes de salir para evitar crear una orden duplicada.';
            return false;
        }
        if (this.loading || this.creatingClient) return false;
        if (!this.saleForm.dirty) return true;
        const result = await Swal.fire({
            title: 'Hay cambios sin guardar', text: 'Si sales ahora, perderás los cambios de esta orden.',
            icon: 'warning', showCancelButton: true, confirmButtonText: 'Salir sin guardar',
            cancelButtonText: 'Seguir editando', reverseButtons: true, focusCancel: true
        });
        return result.isConfirmed;
    }

    cancelForm(): void { void this.router.navigateByUrl(this.returnTo); }

    retryUncertainCreate(): void {
        if (!this.createOutcomeUnknown || !this.createRequestKey || !this.createRequestPayload || this.loading) return;
        this.sendCreateRequest(this.createRequestPayload);
    }

    private sendCreateRequest(payload: SalePayload): void {
        this.createRequestKey ??= globalThis.crypto?.randomUUID?.() ??
            'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, token => {
                const random = Math.random() * 16 | 0;
                return (token === 'x' ? random : (random & 3 | 8)).toString(16);
            });
        this.createRequestPayload ??= structuredClone(payload);
        this.loading = true;
        this.error = '';
        this.saleService.createSale(this.createRequestPayload, this.createRequestKey).subscribe({
            next: () => {
                this.loading = false;
                this.createOutcomeUnknown = false;
                this.createRequestKey = null;
                this.createRequestPayload = null;
                this.saleForm.enable();
                this.saleForm.markAsPristine();
                Swal.fire('Creado', this.isQuote ? 'Cotización creada con éxito.' : 'Orden de venta creada con éxito.', 'success')
                    .then(() => { void this.router.navigateByUrl(this.returnTo); });
            },
            error: err => {
                this.loading = false;
                if (err?.status === 0 || err?.status >= 500) {
                    this.createOutcomeUnknown = true;
                    this.error = 'No se confirmó la respuesta del servidor. Reintenta para recuperar el mismo guardado; no cambies la orden.';
                    this.saleForm.disable();
                } else {
                    this.createRequestKey = null;
                    this.createRequestPayload = null;
                    this.error = err?.error?.detail || 'No se pudo guardar la orden. Corrige los datos e inténtalo de nuevo.';
                }
                this.cdr.detectChanges();
            }
        });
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
                this.addItem(undefined, false);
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
            next: data => { this.products = saleOptions(data); settle(); },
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
        if (this.canManageClients) this.clientTerms.next('');
    }

    loadMoreProducts(): void {
        if (!this.productHasMore || this.loadingMoreProducts || this.searching) return;
        this.loadingMoreProducts = true;
        const term = this.productTerm;
        this.productService.getProducts(term, this.productSkip, 100).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: page => {
                if (term === this.productTerm) {
                    const options = saleOptions(page, term);
                    const known = new Set(this.products.map(item => `${item.product_id}:${item.variant_id ?? ''}`));
                    this.products = [...this.products, ...options.filter(item => !known.has(`${item.product_id}:${item.variant_id ?? ''}`))];
                    this.productSkip += page.length;
                    this.productHasMore = page.length === 100;
                }
                this.loadingMoreProducts = false;
                this.cdr.detectChanges();
            },
            error: () => { this.loadingMoreProducts = false; this.searchFailed = true; this.cdr.detectChanges(); }
        });
    }

    loadMoreClients(): void {
        if (!this.canManageClients || !this.clientHasMore || this.loadingMoreClients || this.searchingClients) return;
        this.loadingMoreClients = true;
        const q = this.clientTerm;
        this.clientService.getClients({ ...(q ? { q } : {}), skip: this.clientSkip, limit: 100 })
            .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
                next: page => {
                    if (q === this.clientTerm) {
                        const known = new Set(this.clients.map(client => client.id));
                        this.clients = [...this.clients, ...page.filter(client => !known.has(client.id))];
                        this.clientSkip += page.length;
                        this.clientHasMore = page.length === 100;
                    }
                    this.loadingMoreClients = false;
                    this.cdr.detectChanges();
                },
                error: () => { this.loadingMoreClients = false; this.clientCatalogError = 'No se pudieron cargar más clientes. Vuelve a intentarlo.'; this.cdr.detectChanges(); }
            });
    }

    closeClient(): void {
        this.clientOpen = false;
        this.clientError = '';
        this.quickClient.reset();
    }

    createClient(): void {
        if (!this.canManageClients || this.creatingClient || this.quickClient.invalid) return;
        const { name, tax_id, email, phone } = this.quickClient.getRawValue();
        this.creatingClient = true;
        this.clientError = '';
        this.clientService.createClient({ name: name.trim(), tax_id: tax_id.trim() || undefined,
            email: email.trim() || undefined, phone: phone.trim() || undefined })
            .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: client => {
                this.creatingClient = false;
                this.clients = [client, ...this.clients.filter(c => c.id !== client.id)];
                this.saleForm.patchValue({ client_id: client.id });
                this.closeClient();
                this.cdr.detectChanges();
            },
            error: err => {
                this.creatingClient = false;
                this.clientError = err.status === 409 ? 'Ya existe un cliente con estos datos. Búscalo por documento o correo.'
                    : 'No se pudo crear el cliente. Revisa los datos e inténtalo de nuevo.';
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
                this.originalUpdatedAt = sale.updated_at;
                this.saleForm.patchValue({
                    branch_id: sale.branch_id,
                    client_id: sale.client_id || null,
                    status: sale.status,
                    valid_until: sale.valid_until ? sale.valid_until.split('T')[0] : null,
                    payment_method: sale.payment_method || 'CASH',
                    notes: sale.notes || '',
                    shipping_address: sale.shipping_address || ''
                });

                this.items.clear();
                sale.items?.forEach(item => this.addItem(item, false));
                this.refreshEffectivePrices();
                this.saleForm.markAsPristine();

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

    addItem(saved?: SaleItem, markDirty = true) {
        const selected: SaleOption | null = saved ? {
            product_id: saved.product_id, variant_id: saved.variant_id ?? null,
            name: [saved.product?.name || 'Producto', saved.variant?.name].filter(Boolean).join(' · '),
            sku: saved.variant?.sku || saved.product?.sku, price: saved.price
        } : null;
        const item = this.fb.group({
            selection: this.fb.control<SaleOption | null>(selected, Validators.required),
            quantity: [saved?.quantity ?? 1, [Validators.required, Validators.min(0.01)]],
            price: [saved?.price ?? 0, [Validators.required, Validators.min(0)]],
            discount: [saved?.discount ?? 0, [Validators.min(0)]],
            manualPrice: [false],
            inventoryState: [''],
            warehouseName: [''],
            availableQuantity: [null as number | null]
        });
        item.controls.selection.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(option => {
            item.patchValue({ price: option?.price ?? 0, discount: 0, manualPrice: false }, { emitEvent: false });
            this.loadItemAvailability(item);
            this.refreshEffectivePrices();
        });
        item.controls.quantity.valueChanges.pipe(debounceTime(300), takeUntilDestroyed(this.destroyRef))
            .subscribe(() => this.loadItemAvailability(item));

        this.items.push(item);
        if (!saved && markDirty) this.saleForm.markAsDirty();
        if (selected) this.loadItemAvailability(item);
    }

    markManualPrice(index: number): void {
        this.items.at(index)?.get('manualPrice')?.setValue(true, { emitEvent: false });
    }

    refreshEffectivePrices(): void {
        const requestId = ++this.pricingRequestId;
        const clientId = this.saleForm.get('client_id')?.value as string | null;
        const rows = this.items.controls.map(item => ({
            product_id: (item.get('selection')?.value as SaleOption | null)?.product_id,
            variant_id: (item.get('selection')?.value as SaleOption | null)?.variant_id,
            quantity: Number(item.get('quantity')?.value || 1), price: Number(item.get('price')?.value || 0)
        })).filter((item): item is typeof item & { product_id: string } => !!item.product_id);
        if (!rows.length) {
            this.pricingLoading = false;
            this.pricingError = '';
            this.pricingNotice = '';
            this.effectivePriceListId = null;
            return;
        }
        this.pricingLoading = true;
        this.pricingError = '';
        this.saleService.previewPrices(clientId, rows).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: result => {
                if (requestId !== this.pricingRequestId ||
                    (this.saleForm.get('client_id')?.value as string | null) !== clientId) return;
                this.effectivePriceListId = result.price_list_id ?? null;
                let updated = false;
                for (const price of result.items) {
                    const row = this.items.controls.find(item => {
                        const selection = item.get('selection')?.value as SaleOption | null;
                        return selection?.product_id === price.product_id && (selection.variant_id ?? null) === (price.variant_id ?? null);
                    });
                    if (row && (this.effectivePriceListId || !row.get('manualPrice')?.value)) {
                        if (Number(row.get('price')?.value) !== price.price) {
                            row.get('price')?.setValue(price.price, { emitEvent: false });
                            updated = true;
                        }
                        if (this.effectivePriceListId) row.get('manualPrice')?.setValue(false, { emitEvent: false });
                    }
                }
                this.pricingNotice = this.effectivePriceListId
                    ? 'Los precios de la lista del cliente se aplican al guardar. Para mantener coherencia, el precio unitario está bloqueado.'
                    : (updated ? 'Los precios se actualizaron según el catálogo.' : '');
                this.pricingLoading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (requestId !== this.pricingRequestId) return;
                this.pricingLoading = false;
                this.effectivePriceListId = null;
                this.pricingError = 'No se pudo verificar la lista de precios. Los importes actuales se conservaron.';
                this.cdr.detectChanges();
            }
        });
    }

    private refreshInventoryAvailability(): void {
        this.items.controls.forEach(item => this.loadItemAvailability(item));
    }

    loadItemAvailability(item: AbstractControl): void {
        const option = item.get('selection')?.value as SaleOption | null;
        const branchId = this.saleForm.get('branch_id')?.value as string | null;
        if (!option || !branchId) {
            item.patchValue({ inventoryState: option ? 'SELECT_BRANCH' : '', availableQuantity: null }, { emitEvent: false });
            return;
        }
        const selectedKey = `${branchId}:${option.product_id}:${option.variant_id ?? ''}`;
        item.patchValue({ inventoryState: 'LOADING' }, { emitEvent: false });
        this.saleService.getAvailability(branchId, option.product_id).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
            next: rows => {
                const current = item.get('selection')?.value as SaleOption | null;
                const currentKey = `${this.saleForm.get('branch_id')?.value}:${current?.product_id}:${current?.variant_id ?? ''}`;
                if (currentKey !== selectedKey) return;
                const result = rows.find(row => (row.variant_id ?? null) === option.variant_id);
                item.patchValue({ inventoryState: result?.state || 'ERROR', warehouseName: result?.warehouse_name || '',
                    availableQuantity: result?.available_quantity ?? null }, { emitEvent: false });
                this.cdr.detectChanges();
            },
            error: () => {
                const current = item.get('selection')?.value as SaleOption | null;
                if (`${this.saleForm.get('branch_id')?.value}:${current?.product_id}:${current?.variant_id ?? ''}` === selectedKey) {
                    item.patchValue({ inventoryState: 'ERROR', warehouseName: '', availableQuantity: null }, { emitEvent: false });
                    this.cdr.detectChanges();
                }
            }
        });
    }

    removeItem(index: number) {
        this.items.removeAt(index);
        this.saleForm.markAsDirty();
        this.refreshEffectivePrices();
    }

    getItemSubtotal(index: number): number {
        const item = this.items.at(index);
        const qty = item.get('quantity')?.value || 0;
        const price = item.get('price')?.value || 0;
        const discount = item.get('discount')?.value || 0;
        return (qty * price) - discount;
    }

    get totalAmount(): number {
        let total = 0;
        for (let i = 0; i < this.items.length; i++) {
            total += this.getItemSubtotal(i);
        }
        return total;
    }

    onSubmit() {
        if (this.loading || this.clientOpen || this.creatingClient || this.createOutcomeUnknown) return;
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

        const invalidLine = this.items.controls.some(row => {
            const quantity = Number(row.get('quantity')?.value);
            const price = Number(row.get('price')?.value);
            const discount = Number(row.get('discount')?.value || 0);
            return !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(price) || price < 0 ||
                !Number.isFinite(discount) || discount < 0 || discount > quantity * price;
        });
        if (invalidLine) {
            this.error = 'Revisa cantidades, precios y descuentos. El descuento no puede superar el valor de la línea.';
            this.saleForm.markAllAsTouched();
            return;
        }
        if (this.pricingLoading || this.pricingError) {
            this.error = this.pricingLoading ? 'Espera a que se verifiquen los precios del cliente.' : 'Reintenta la consulta de precios antes de guardar.';
            return;
        }

        this.loading = true;
        const formValue = this.saleForm.value;
        const items = formValue.items.map((item: { selection: SaleOption; quantity: number; price: number; discount: number }) => ({
            product_id: item.selection.product_id,
            variant_id: item.selection.variant_id,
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
        if (this.isEditMode && this.originalUpdatedAt) payload.expected_updated_at = this.originalUpdatedAt;

        if (this.isEditMode && this.saleId) {
            this.saleService.updateSale(this.saleId, payload).subscribe({
                next: () => {
                    this.loading = false;
                    this.saleForm.markAsPristine();
                    Swal.fire('Actualizado', 'Venta actualizada con éxito.', 'success').then(() => {
                        this.router.navigateByUrl(this.returnTo);
                    });
                },
                error: (err) => {
                    this.loading = false;
                    const detail = err?.error?.detail || 'Error al actualizar la venta.';
                    Swal.fire('Error', detail, 'error');
                    this.cdr.detectChanges();
                }
            });
        } else this.sendCreateRequest(payload);
    }
}
