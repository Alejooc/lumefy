import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelFormDirective } from '../../../theme/shared/components/panel-form.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, HostListener, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AbstractControl, FormBuilder, FormGroup, FormArray, ReactiveFormsModule, FormsModule, Validators } from '@angular/forms';
import { Router, RouterModule, ActivatedRoute } from '@angular/router';
import { PurchaseService } from '../../../core/services/purchase.service';
import { SupplierService, Supplier } from '../../../core/services/supplier.service';
import { ProductService, Product, ProductVariant } from '../../../core/services/product.service';
import { PriceListService, PriceList, PriceListItem } from '../../../core/services/pricelist.service';
import { BranchService, Branch } from '../../../core/services/branch.service';
import { ApiService } from '../../../core/services/api.service';
import { NgSelectModule } from '@ng-select/ng-select';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { Subject, of } from 'rxjs';
import { catchError, debounceTime, distinctUntilChanged, finalize, switchMap } from 'rxjs/operators';

interface SearchablePurchaseItem {
    unique_key: string;
    id: string;
    name: string;
    sku?: string;
    type: 'PRODUCT' | 'VARIANT';
    product: Product;
    variant: ProductVariant | null;
    display: string;
}

interface SupplierOfferOption {
    id: string; supplier_id: string; product_id: string; variant_id?: string | null;
    supplier_sku?: string | null; unit_cost?: number | null; currency?: string | null;
    lead_time_days?: number | null; minimum_order_quantity?: number | null;
    is_preferred: boolean;
}

interface PurchaseFormItemValue {
    selected_item: SearchablePurchaseItem | null;
    product_id: string;
    product_name: string;
    product_sku?: string;
    variant_id: string | null;
    quantity: number;
    unit_cost: number;
    discount: number;
    subtotal: number;
}

@Component({
    selector: 'app-purchase-form',
    standalone: true,
    imports: [PanelTableDirective, PanelFormDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, ReactiveFormsModule, FormsModule, RouterModule, NgSelectModule],
    templateUrl: './purchase-form.component.html',
    styleUrls: ['./purchase-form.component.scss']
})
export class PurchaseFormComponent implements OnInit {
    private readonly auth = inject(AuthService);
    readonly currencyCode = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';
    purchaseForm: FormGroup;
    suppliers: Supplier[] = [];
    products: Product[] = [];
    searchableItems: SearchablePurchaseItem[] = []; // Unified list of products and variants
    private readonly productSearchTerms = new Subject<string>();
    productSearchLoading = false;
    productSearchError = false;
    private lastProductSearch = '';
    selectedSearchItem: SearchablePurchaseItem | null = null; // Bound to ng-select

    currentPriceList: PriceList | null = null;
    priceListLoading = false;
    priceListNotice = '';
    private priceListRequestId = 0;
    loading = false;
    error = '';
    catalogLoadErrors: string[] = [];
    private requiredCatalogErrors: string[] = [];
    catalogsReady = false;
    private requiredCatalogsPending = 0;
    private readonly supplierSearchTerms = new Subject<string>();
    supplierSearchLoading = false;
    supplierOffers: SupplierOfferOption[] = [];
    supplierOffersLoading = false;
    supplierOfferNotice = '';
    supplierChangeNotice = '';
    private readonly costSources = new WeakMap<AbstractControl, string>();
    private preservingSupplierCosts = false;
    private supplierOffersRequestId = 0;

    // Inputs for adding item
    newItemQuantity: number = 1;
    newItemCost: number = 0;
    newItemDiscount: number = 0;

    private router = inject(Router);
    private fb = inject(FormBuilder);
    private purchaseService = inject(PurchaseService);
    private supplierService = inject(SupplierService);
    private productService = inject(ProductService);
    private priceListService = inject(PriceListService);
    private cdr = inject(ChangeDetectorRef);

    branches: Branch[] = [];
    private branchService = inject(BranchService);
    private api = inject(ApiService);
    private permissions = inject(PermissionService);
    associationSaving = false;

    priceLists: PriceList[] = [];

    constructor() {
        this.purchaseForm = this.fb.group({
            supplier_id: [null, Validators.required],
            branch_id: ['', Validators.required],
            price_list_id: [''],
            payment_method: ['CASH', Validators.required],
            notes: [''],
            order_date: [''],
            expected_date: [''],
            reference_number: [''],
            items: this.fb.array([])
        });
    }

    get items() {
        return this.purchaseForm.get('items') as FormArray;
    }

    async canDeactivate(): Promise<boolean> {
        if (this.loading) return false;
        if (!this.purchaseForm.dirty) return true;
        const result = await Swal.fire({
            title: 'Hay una compra sin guardar', text: 'Si sales, perderás los cambios de esta compra.',
            icon: 'warning', showCancelButton: true, confirmButtonText: 'Descartar cambios', cancelButtonText: 'Seguir editando'
        });
        return result.isConfirmed;
    }

    @HostListener('window:beforeunload', ['$event'])
    protectDraft(event: BeforeUnloadEvent): void {
        if (this.purchaseForm.dirty || this.loading) { event.preventDefault(); event.returnValue = ''; }
    }

    getSupplierName(supplierId: string): string {
        return this.suppliers.find(supplier => supplier.id === supplierId)?.name || 'Seleccionado';
    }

    getBranchName(branchId: string): string {
        return this.branches.find(branch => branch.id === branchId)?.name || 'Seleccionado';
    }

    private route = inject(ActivatedRoute);

    ngOnInit() {
        this.productSearchTerms.pipe(
            debounceTime(250), distinctUntilChanged(),
            switchMap(term => {
                this.productSearchLoading = true;
                this.productSearchError = false;
                return this.productService.getProducts(term, 0, 100, true).pipe(
                    catchError(() => { this.productSearchError = true; return of(null); }),
                    finalize(() => { this.productSearchLoading = false; })
                );
            })
        ).subscribe(products => {
            if (products) {
                const selectedIds = new Set(this.items.controls.map(row => row.get('product_id')?.value));
                const selected = this.products.filter(product => selectedIds.has(product.id));
                this.products = [...selected.filter(product => !products.some(p => p.id === product.id)), ...products];
                this.prepareSearchableItems();
            }
            this.cdr.markForCheck();
        });
        this.loading = true;

        this.supplierSearchTerms.pipe(
            debounceTime(250),
            distinctUntilChanged(),
            switchMap(term => {
                this.supplierSearchLoading = true;
                return this.supplierService.getSuppliers(term, 0, 100).pipe(
                    catchError(() => of(this.suppliers)),
                    finalize(() => this.supplierSearchLoading = false)
                );
            })
        ).subscribe(suppliers => {
            const selectedId = this.purchaseForm.get('supplier_id')?.value;
            const selected = this.suppliers.find(supplier => supplier.id === selectedId);
            this.suppliers = selected && !suppliers.some(supplier => supplier.id === selected.id)
                ? [selected, ...suppliers]
                : suppliers;
            this.cdr.detectChanges();
        });

        this.purchaseForm.get('supplier_id')?.valueChanges.subscribe(supplierId => {
            this.handleSupplierChange(supplierId);
        });

        this.purchaseForm.get('price_list_id')?.valueChanges.subscribe(plId => {
            this.handlePriceListChange(plId || '');
        });

        this.loadDependencies();
    }

    searchSuppliers(term: string): void {
        this.supplierSearchTerms.next(term || '');
    }

    searchProducts(term: string): void {
        this.lastProductSearch = term || '';
        this.productSearchTerms.next(this.lastProductSearch);
    }

    loadDependencies() {
        this.loading = true;
        this.error = '';
        this.catalogsReady = false;
        this.catalogLoadErrors = [];
        this.requiredCatalogErrors = [];
        this.requiredCatalogsPending = 3;
        const settleRequiredCatalog = (errorMessage?: string) => {
            if (errorMessage) {
                this.catalogLoadErrors.push(errorMessage);
                this.requiredCatalogErrors.push(errorMessage);
            }
            this.requiredCatalogsPending -= 1;
            if (this.requiredCatalogsPending === 0) {
                this.loading = false;
                this.catalogsReady = this.requiredCatalogErrors.length === 0;
                this.cdr.detectChanges();
            }
        };

        this.supplierService.getSuppliers().subscribe({
            next: d => { this.suppliers = d; settleRequiredCatalog(); },
            error: e => { console.error('Suppliers error', e); settleRequiredCatalog('No se pudieron cargar los proveedores.'); }
        });
        this.productService.getProducts().subscribe({
            next: d => {
                this.products = d;
                this.prepareSearchableItems();
                settleRequiredCatalog();
            },
            error: e => { console.error('Products error', e); settleRequiredCatalog('No se pudo cargar el catálogo de productos.'); }
        });
        this.branchService.getBranches().subscribe({
            next: d => { this.branches = d; settleRequiredCatalog(); },
            error: e => { console.error('Branches error', e); settleRequiredCatalog('No se pudieron cargar las sucursales.'); }
        });
        this.priceListService.getPriceLists().subscribe({
            next: d => {
                this.priceLists = d;
                this.cdr.detectChanges();
            },
            error: e => {
                console.error('PriceLists error', e);
                this.catalogLoadErrors.push('No se pudieron cargar las listas de precios. Puedes continuar con coste manual.');
                this.cdr.detectChanges();
            }
        });
    }

    prepareSearchableItems() {
        this.searchableItems = [];
        this.products.forEach(p => {
            // Add Main Product
            this.searchableItems.push({
                unique_key: `P-${p.id}`,
                id: p.id,
                name: p.name,
                sku: p.sku,
                type: 'PRODUCT',
                product: p,
                variant: null,
                display: `${p.name} ${p.sku ? '(' + p.sku + ')' : ''} ${p.barcode ? '· ' + p.barcode : ''}`
            });

            // Add Variants (if any)
            if (p.variants && p.variants.length > 0) {
                p.variants.forEach(v => {
                    this.searchableItems.push({
                        unique_key: `V-${v.id}`,
                        id: v.id, // Variant ID
                        name: `${p.name} - ${v.name}`,
                        sku: v.sku || p.sku,
                        type: 'VARIANT',
                        product: p,
                        variant: v,
                        display: `${p.name} - ${v.name} (${v.sku || p.sku || 'No SKU'}) ${v.barcode || p.barcode ? '· ' + (v.barcode || p.barcode) : ''}`
                    });
                });
            }
        });
        this.applySupplierOfferSearchAliases();
    }

    addItem() {
        const itemGroup = this.fb.group({
            selected_item: [null], // Bound to ng-select
            product_id: ['', Validators.required],
            product_name: [''],
            product_sku: [''],
            variant_id: [null],
            quantity: [1, [Validators.required, Validators.min(1)]],
            unit_cost: [0, [Validators.required, Validators.min(0)]],
            discount: [0],
            subtotal: [{ value: 0, disabled: true }]
        });

        // Compute subtotal on changes
        itemGroup.valueChanges.subscribe(val => {
            void val;
            this.updateSubtotal(itemGroup);
        });

        this.items.push(itemGroup);
        this.items.markAsDirty();
    }

    onProductSelect(item: SearchablePurchaseItem, index: number) {
        if (!item) return;

        // We are updating an existing row at 'index'
        const currentRow = this.items.at(index) as FormGroup;

        if (item.type === 'VARIANT') {
            // Direct variant selection
            this.updateRowWithItem(currentRow, item.product, item.variant);
        } else {
            // Main product selection
            if (item.product.variants && item.product.variants.length > 0) {
                // Prompt for variant
                this.promptVariantSelection(item.product, currentRow);
            } else {
                // No variants, add directly
                this.updateRowWithItem(currentRow, item.product, null);
            }
        }
    }

    promptVariantSelection(product: Product, row: FormGroup) {
        // We need to temporarily clear the selection if they cancel? 
        // Or just let them re-select.

        const options: Record<string, string> = {};
        (product.variants || []).forEach((v: ProductVariant) => {
            options[v.id] = v.name;
        });

        Swal.fire({
            title: 'Selecciona una Variante',
            text: product.name,
            input: 'select',
            inputOptions: options,
            inputPlaceholder: 'Elige una opción',
            showCancelButton: true
        }).then((result) => {
            if (result.isConfirmed && result.value) {
                const selectedVariant = (product.variants || []).find((v: ProductVariant) => v.id === result.value);
                this.updateRowWithItem(row, product, selectedVariant);
            } else {
                // If cancelled, maybe reset the selection?
                // row.patchValue({ selected_item: null });
                // But let's leave it for now or implement if needed.
                // Resetting might be better UX if mandatory.
                row.patchValue({ selected_item: null });
            }
            this.cdr.detectChanges(); // CRITICAL FIX for UI Lag
        });
    }

    updateRowWithItem(row: FormGroup, product: Product, variant: ProductVariant | null = null) {
        const supplierOffer = this.getSupplierOffer(product.id, variant?.id || null);
        const exactVariantCost = variant
            ? this.currentPriceList?.items?.find(item => item.product_id === product.id && item.variant_id === variant.id)?.price ?? null
            : null;
        const offerCurrencyMatches = supplierOffer?.unit_cost !== null && supplierOffer?.unit_cost !== undefined &&
            !!supplierOffer.currency && supplierOffer.currency.toUpperCase() === this.currencyCode.toUpperCase();
        const cost = offerCurrencyMatches ? Number(supplierOffer?.unit_cost) : (exactVariantCost ?? this.getCost(product));
        this.costSources.set(row, offerCurrencyMatches ? 'Oferta del proveedor'
            : this.getCostFromPriceList(product.id, variant?.id) !== null ? 'Lista de costos' : 'Costo del producto');
        // If variant has extra cost, add it? 
        // Variant should have cost_extra.
        let finalCost = cost;
        if (variant && exactVariantCost === null && variant.cost_extra) {
            if (!offerCurrencyMatches) finalCost += variant.cost_extra;
        }
        this.supplierOfferNotice = supplierOffer && !offerCurrencyMatches && supplierOffer.unit_cost !== null && supplierOffer.unit_cost !== undefined
            ? `La moneda del proveedor es ${supplierOffer.currency || 'desconocida'}; se conserva el costo actual porque no hay conversión configurada.`
            : '';

        const name = variant ? `${product.name} - ${variant.name}` : product.name;

        row.patchValue({
            product_id: product.id,
            product_name: name,
            product_sku: variant?.sku || product.sku || '',
            variant_id: variant ? variant.id : null,
            unit_cost: finalCost,
            // selected_item is already set by ng-select binding, but if this came from modal 
            // and the user selected "Shirt" (Main) -> Modal -> "Red", 
            // the ng-select still shows "Shirt". 
            // We might want to update ng-select to show layout of variant?
            // But searchableItems has variants as separate items.
            // If user selected Main Product, ng-select holds Main Product object.
            // That is fine, we just display "Shirt - Red" in the read-only label below if needed.
        });

        this.cdr.detectChanges();
    }

    // updateSubtotal and getCost helpers remain same...
    updateSubtotal(group: FormGroup) {
        const q = group.get('quantity')?.value || 0;
        const c = group.get('unit_cost')?.value || 0;
        const d = group.get('discount')?.value || 0;
        const sub = (q * c) - d;
        group.get('subtotal')?.setValue(sub, { emitEvent: false });
    }

    getCost(product: Product): number {
        // Simple logic: lookup by pricelist or use product default cost
        let cost = product.cost || 0;
        if (this.currentPriceList) {
            const plCost = this.getCostFromPriceList(product.id);
            if (plCost !== null) cost = plCost;
        }
        return cost;
    }

    // ... (rest of methods like loadBranches, loadPriceLists, etc. can stay or be simplified)

    handleSupplierChange(supplierId: string | null) {
        this.supplierOffers = [];
        this.applySupplierOfferSearchAliases();
        this.supplierChangeNotice = this.items.controls.some(control => !!control.get('product_id')?.value)
            ? 'Cambiaste de proveedor. Se conservaron los costos de las líneas existentes; revisa compatibilidad y actualízalos manualmente.'
            : '';
        this.supplierOfferNotice = '';
        const requestId = ++this.supplierOffersRequestId;
        if (!supplierId) {
            this.supplierOffersLoading = false;
            this.purchaseForm.patchValue({ price_list_id: '' });
            return;
        }
        this.supplierOffersLoading = true;
        this.api.get<SupplierOfferOption[]>(`/supplier-product-links/?supplier_id=${encodeURIComponent(supplierId)}`).subscribe({
            next: offers => {
                if (requestId !== this.supplierOffersRequestId || this.purchaseForm.get('supplier_id')?.value !== supplierId) return;
                this.supplierOffers = offers;
                this.supplierOffersLoading = false;
                this.applySupplierOfferSearchAliases();
                this.cdr.detectChanges();
            },
            error: () => {
                if (requestId !== this.supplierOffersRequestId) return;
                this.supplierOffersLoading = false;
                this.supplierOfferNotice = 'No se pudieron cargar las referencias del proveedor. Puedes continuar con costo manual.';
                this.cdr.detectChanges();
            }
        });
        const supplier = this.suppliers.find(s => s.id === supplierId);
        this.preservingSupplierCosts = true;
        if (supplier && supplier.price_list_id) {
            this.purchaseForm.patchValue({ price_list_id: supplier.price_list_id });
        } else {
            this.currentPriceList = null;
            this.purchaseForm.patchValue({ price_list_id: '' });
        }
        this.preservingSupplierCosts = false;
    }

    costSource(row: AbstractControl): string { return this.costSources.get(row) || 'Costo manual'; }
    markManualCost(row: AbstractControl): void { this.costSources.set(row, 'Costo editado manualmente'); }

    private getSupplierOffer(productId: string, variantId: string | null): SupplierOfferOption | undefined {
        const variantOffers = variantId
            ? this.supplierOffers.filter(offer => offer.product_id === productId && offer.variant_id === variantId)
            : [];
        const generalOffers = this.supplierOffers.filter(offer => offer.product_id === productId && !offer.variant_id);
        return variantOffers.find(offer => offer.is_preferred) || variantOffers[0]
            || generalOffers.find(offer => offer.is_preferred) || generalOffers[0];
    }

    private applySupplierOfferSearchAliases(): void {
        this.searchableItems.forEach(item => {
            const offer = this.getSupplierOffer(item.product.id || '', item.variant?.id || null);
            const base = item.type === 'VARIANT'
                ? `${item.product.name} - ${item.variant?.name} (${item.variant?.sku || item.product.sku || 'No SKU'}) ${item.variant?.barcode || item.product.barcode ? '· ' + (item.variant?.barcode || item.product.barcode) : ''}`
                : `${item.product.name} ${item.product.sku ? '(' + item.product.sku + ')' : ''} ${item.product.barcode ? '· ' + item.product.barcode : ''}`;
            item.display = offer?.supplier_sku ? `${base} · Ref. ${offer.supplier_sku}` : base;
        });
    }

    supplierOfferForRow(row: AbstractControl): SupplierOfferOption | undefined {
        const productId = row.get('product_id')?.value as string | undefined;
        const variantId = row.get('variant_id')?.value as string | null | undefined;
        return productId ? this.getSupplierOffer(productId, variantId || null) : undefined;
    }

    canAssociateSupplier(row: AbstractControl): boolean {
        return !!this.purchaseForm.get('supplier_id')?.value && !!row.get('product_id')?.value
            && !this.supplierOffersLoading && !this.supplierOfferForRow(row)
            && this.permissions.hasPermission('manage_inventory');
    }

    async associateSupplier(row: AbstractControl): Promise<void> {
        if (!this.canAssociateSupplier(row) || this.associationSaving) return;
        const supplierId = this.purchaseForm.get('supplier_id')?.value;
        const productId = row.get('product_id')?.value;
        const variantId = row.get('variant_id')?.value || null;
        const result = await Swal.fire({
            title: 'Asociar al proveedor',
            text: 'Introduce la referencia del proveedor. El coste de esta compra se conservará.',
            input: 'text', inputLabel: 'Referencia del proveedor', inputAttributes: { maxlength: '255' },
            showCancelButton: true, confirmButtonText: 'Asociar', cancelButtonText: 'Cancelar',
            inputValidator: value => value.trim() ? undefined : 'Introduce una referencia.'
        });
        if (!result.isConfirmed || this.associationSaving || !this.canAssociateSupplier(row)
            || this.purchaseForm.get('supplier_id')?.value !== supplierId
            || row.get('product_id')?.value !== productId || (row.get('variant_id')?.value || null) !== variantId) return;
        this.associationSaving = true;
        this.api.post<SupplierOfferOption>('/supplier-product-links/', {
            supplier_id: supplierId, product_id: productId, variant_id: variantId,
            supplier_sku: String(result.value).trim(), is_preferred: false
        }).pipe(finalize(() => { this.associationSaving = false; this.cdr.markForCheck(); })).subscribe({
            next: offer => {
                if (this.purchaseForm.get('supplier_id')?.value === supplierId) {
                    this.supplierOffers = [...this.supplierOffers, offer];
                    this.applySupplierOfferSearchAliases();
                }
                this.swalToast('Referencia asociada');
            },
            error: err => Swal.fire('No se pudo asociar', err.error?.detail || 'Intenta nuevamente.', 'error')
        });
    }

    handlePriceListChange(priceListId: string) {
        const requestId = ++this.priceListRequestId;
        const preserveCosts = this.preservingSupplierCosts;
        this.currentPriceList = null;
        this.priceListLoading = false;
        this.priceListNotice = '';
        if (!priceListId) {
            this.priceListNotice = 'Costo manual: puedes conservar o editar el costo de cada línea.';
            return;
        }

        this.priceListLoading = true;
        this.priceListService.getPriceList(priceListId).subscribe({
            next: (pl) => {
                if (requestId !== this.priceListRequestId || this.purchaseForm.get('price_list_id')?.value !== priceListId) return;
                this.currentPriceList = pl;
                this.priceListLoading = false;
                let missingCosts = 0;
                this.items.controls.forEach(control => {
                    const pid = control.get('product_id')?.value;
                    if (pid) {
                        if (preserveCosts || ['Costo editado manualmente', 'Oferta del proveedor'].includes(this.costSource(control))) {
                            missingCosts += 1;
                            return;
                        }
                        const variantId = control.get('variant_id')?.value;
                        const newCost = this.getCostFromPriceList(pid, variantId);
                        if (newCost !== null) {
                            const variant = this.products.find(product => product.id === pid)?.variants?.find(item => item.id === variantId);
                            const isVariantSpecificPrice = this.currentPriceList.items?.some(item =>
                                item.product_id === pid && item.variant_id === variantId && !!variantId);
                            control.patchValue({ unit_cost: newCost + (!isVariantSpecificPrice ? (variant?.cost_extra || 0) : 0) });
                            this.costSources.set(control, 'Lista de costos');
                        } else {
                            missingCosts += 1;
                        }
                    }
                });
                this.priceListNotice = missingCosts
                    ? `Lista “${pl.name}” aplicada. ${missingCosts} línea(s) conservan su costo actual por falta de precio o por tener un costo propio.`
                    : `Lista “${pl.name}” aplicada; actualizó los costos de las líneas existentes.`;
                this.cdr.detectChanges();
            },
            error: () => {
                if (requestId !== this.priceListRequestId || this.purchaseForm.get('price_list_id')?.value !== priceListId) return;
                this.priceListLoading = false;
                this.currentPriceList = null;
                this.priceListNotice = 'No se pudo cargar la lista. Los costos actuales se conservaron; reintenta o selecciona costo manual.';
                this.cdr.detectChanges();
            }
        });
    }

    getCostFromPriceList(productId: string, variantId?: string | null): number | null {
        if (!this.currentPriceList || !this.currentPriceList.items) return null;
        const item = variantId
            ? this.currentPriceList.items.find((i: PriceListItem) => i.product_id === productId && i.variant_id === variantId) ||
                this.currentPriceList.items.find((i: PriceListItem) => i.product_id === productId && !i.variant_id)
            : this.currentPriceList.items.find((i: PriceListItem) => i.product_id === productId && !i.variant_id);
        return item ? item.price : null;
    }

    removeItem(index: number) {
        this.items.removeAt(index);
        this.items.markAsDirty();
    }

    get totalAmount() {
        return this.items.controls.reduce((acc, control) => {
            const val = control.getRawValue(); // getRawValue to include disabled subtotal
            return acc + (val.subtotal || 0);
        }, 0);
    }

    swalToast(msg: string) {
        Swal.fire({
            toast: true,
            position: 'top-end',
            icon: 'success',
            title: msg,
            showConfirmButton: false,
            timer: 1500
        });
    }

    onSubmit() {
        if (this.loading) return;
        if (!this.catalogsReady) {
            this.error = 'No se puede guardar la compra hasta que proveedores, productos y sucursales se hayan cargado correctamente.';
            return;
        }
        if (this.purchaseForm.invalid) return;
        if (this.items.length === 0) {
            Swal.fire('Advertencia', 'Agregue al menos un producto.', 'warning');
            return;
        }

        this.loading = true;
        const formVal = this.purchaseForm.getRawValue();

        // Prepare payload - Similar to before but we might need to handle variant info in notes if backend doesn't support it
        // User asked for UI, backend support for purchase variants is a separate task properly, 
        // but likely we can send prompt text in notes for now.

        let notesKey = formVal.notes || '';
        const formItems = formVal.items as PurchaseFormItemValue[];
        const invalidDiscount = formItems.some((item: PurchaseFormItemValue) => {
            const quantity = Number(item.quantity);
            const unitCost = Number(item.unit_cost);
            const discount = Number(item.discount || 0);
            return !Number.isFinite(quantity) || quantity <= 0 || !Number.isFinite(unitCost) || unitCost < 0 ||
                !Number.isFinite(discount) || discount < 0 || discount > quantity * unitCost;
        });
        if (invalidDiscount) {
            this.loading = false;
            this.error = 'Revisa cantidad, costo y descuento: el descuento no puede superar el importe de la línea.';
            this.cdr.detectChanges();
            return;
        }
        this.error = '';
        const variantNotes = formItems
            .filter((i: PurchaseFormItemValue) => i.variant_id)
            .map((i: PurchaseFormItemValue) => `- ${i.quantity}x ${i.product_name}`)
            .join('\n');

        if (variantNotes) {
            notesKey += `\n\nDetalle Variantes:\n${variantNotes}`;
        }

        const payload = {
            ...formVal,
            notes: notesKey,
            branch_id: formVal.branch_id || null,
            order_date: formVal.order_date || null,
            expected_date: formVal.expected_date || null,
            reference_number: formVal.reference_number || null,
            supplier_id: formVal.supplier_id || null, // Although required
            price_list_id: formVal.price_list_id || null,
            payment_method: formVal.payment_method || 'CASH',
            items: formItems.map((i: PurchaseFormItemValue) => ({
                product_id: i.product_id,
                variant_id: i.variant_id || null, // Include variant_id
                quantity: i.quantity,
                unit_cost: Number(i.unit_cost) - (Number(i.discount || 0) / Number(i.quantity))
            }))
        };

        this.purchaseService.createPurchase(payload).subscribe({
            next: () => {
                this.loading = false;
                this.purchaseForm.markAsPristine();
                this.cdr.detectChanges();
                Swal.fire('Creada', 'Orden de compra creada exitosamente.', 'success').then(() => {
                    this.router.navigate(['/purchasing/orders']);
                });
            },
            error: (err) => {
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Error', 'No se pudo crear la orden: ' + (err.error?.detail || err.message), 'error');
            }
        });
    }
}
