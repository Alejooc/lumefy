import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormBuilder, FormGroup, FormArray, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { productImageUrl } from '../../../core/services/product.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import { RichTextEditorComponent } from '../../../theme/shared/components/rich-text-editor/rich-text-editor.component';
import { CategoryService, Category } from '../../categories/category.service';
import Swal from 'sweetalert2';

interface Brand { id: string; name: string; }
interface UnitOfMeasure { id: string; name: string; abbreviation?: string; }
interface ProductImageInput { image_url: string; order: number; }
interface ProductVariantInput {
    id?: string | null;
    name: string;
    sku?: string;
    barcode?: string;
    price_extra?: number;
    cost_extra?: number;
    price?: number | null;
    attributes?: Record<string, unknown>;
    color?: string;
    size?: string;
    weight?: number | null;
}
interface ProductDetailResponse {
    id: string;
    variants?: ProductVariantInput[];
    images?: ProductImageInput[];
    visible_in_ecommerce?: boolean;
    [key: string]: unknown;
}
interface ProductSaveResponse {
    id: string;
}
@Component({
    selector: 'app-product-form',
    standalone: true,
    imports: [CommonModule, ReactiveFormsModule, RouterModule, SharedModule, RichTextEditorComponent],
    templateUrl: './product-form.component.html',
    styleUrls: ['./product-form.component.scss']
})
export class ProductFormComponent implements OnInit, OnDestroy {
    form: FormGroup;
    isEditMode = false;
    productId: string | null = null;
    isLoading = false;
    activeTab = 'general';
    images: ProductImageInput[] = [];
    isUploading = false;
    variantSaveError = '';

    categories: Category[] = [];
    brands: Brand[] = [];
    units: UnitOfMeasure[] = [];

    productTypes = [
        { value: 'STORABLE', label: 'Almacenable' },
        { value: 'CONSUMABLE', label: 'Consumible' },
        { value: 'SERVICE', label: 'Servicio' }
    ];

    private fb = inject(FormBuilder);
    private api = inject(ApiService);
    private categoryService = inject(CategoryService);
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private cdr = inject(ChangeDetectorRef);
    private readonly beforeUnloadHandler = (event: BeforeUnloadEvent) => {
        if (!this.form.dirty || this.isLoading) return;
        event.preventDefault();
        event.returnValue = '';
    };

    displayImageUrl(value: string | null | undefined): string {
        return productImageUrl(value);
    }

    constructor() {
        this.form = this.fb.group({
            // General
            name: ['', Validators.required],
            internal_reference: [''],
            sku: [''],
            barcode: [''],
            description: [''],
            image_url: [''],
            product_type: ['STORABLE'],

            // Classification
            category_id: [null],
            brand_id: [null],

            // Pricing
            price: [0, [Validators.required, Validators.min(0)]],
            cost: [0, [Validators.min(0)]],
            tax_rate: [0, [Validators.min(0), Validators.max(100)]],

            // Physical
            weight: [null],
            volume: [null],
            unit_of_measure_id: [null],
            purchase_uom_id: [null],

            // Inventory
            track_inventory: [true],
            tracking_type: ['NONE'],
            min_stock: [0],
            sale_ok: [true],
            purchase_ok: [true],
            visible_in_ecommerce: [false],

            // Variants
            variants: this.fb.array([])
        });
    }

    get variants(): FormArray {
        return this.form.get('variants') as FormArray;
    }

    ngOnInit(): void {
        window.addEventListener('beforeunload', this.beforeUnloadHandler);
        this.loadCategories();
        this.loadBrands();
        this.loadUnits();

        this.productId = this.route.snapshot.paramMap.get('id');
        if (this.productId) {
            this.isEditMode = true;
            this.loadProduct(this.productId);
        }
    }

    ngOnDestroy(): void {
        window.removeEventListener('beforeunload', this.beforeUnloadHandler);
    }

    async canDeactivate(): Promise<boolean> {
        if (!this.form.dirty || this.isLoading) return true;
        const result = await Swal.fire({
            title: 'Hay cambios sin guardar',
            text: 'Si sales ahora, perderás los cambios del producto.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Descartar cambios',
            cancelButtonText: 'Seguir editando',
            reverseButtons: true
        });
        return result.isConfirmed;
    }

    loadCategories() {
        this.categoryService.getCategories().subscribe({
            next: (data) => { this.categories = data; this.cdr.detectChanges(); },
            error: (err) => console.error('Error loading categories', err)
        });
    }

    loadBrands() {
        this.api.get<Brand[]>('/brands').subscribe({
            next: (data) => { this.brands = data; this.cdr.detectChanges(); },
            error: (err) => console.error('Error loading brands', err)
        });
    }

    loadUnits() {
        this.api.get<UnitOfMeasure[]>('/units-of-measure').subscribe({
            next: (data) => { this.units = data; this.cdr.detectChanges(); },
            error: (err) => console.error('Error loading units', err)
        });
    }

    loadProduct(id: string) {
        this.isLoading = true;
        this.api.get<ProductDetailResponse>(`/products/${id}`).subscribe({
            next: (data) => {
                // Patch main form (exclude variants and images)
                const { variants, images, ...productData } = data;
                this.form.patchValue(productData);

                // Load images
                if (images) {
                    this.images = images.map((img: ProductImageInput) => ({
                        image_url: img.image_url,
                        order: img.order
                    }));
                }

                // Load existing variants
                if (variants && variants.length > 0) {
                    variants.forEach((v: ProductVariantInput) => {
                        this.variants.push(this.fb.group({
                            id: [v.id],
                            name: [v.name, Validators.required],
                            sku: [v.sku || ''],
                            barcode: [v.barcode || ''],
                            price_extra: [v.price_extra || 0],
                            cost_extra: [v.cost_extra || 0],
                            price: [v.price ?? null],
                            color: [(v.attributes?.['color'] || v.attributes?.['colour'] || '') as string],
                            size: [(v.attributes?.['size'] || v.attributes?.['talla'] || v.attributes?.['medida'] || '') as string],
                            weight: [v.weight]
                        }));
                    });
                }

                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: (err) => {
                console.error(err);
                this.isLoading = false;
                Swal.fire('Error', 'No se pudo cargar el producto', 'error');
                this.returnToCatalog();
            }
        });
    }

    addVariant() {
        this.variants.push(this.fb.group({
            id: [null],
            name: ['', Validators.required],
            sku: [''],
            barcode: [''],
            price_extra: [0],
            cost_extra: [0],
            price: [null],
            color: [''],
            size: [''],
            weight: [null]
        }));
    }

    removeVariant(index: number) {
        const variant = this.variants.at(index).value;
        if (variant.id && this.productId) {
            // Delete from server
            this.api.delete(`/products/${this.productId}/variants/${variant.id}`).subscribe({
                next: () => {
                    this.variants.removeAt(index);
                    this.cdr.detectChanges();
                },
                error: () => Swal.fire('Error', 'No se pudo eliminar la variante', 'error')
            });
        } else {
            this.variants.removeAt(index);
        }
    }



    setTab(tab: string) {
        this.activeTab = tab;
    }

    get returnQueryParams(): Record<string, string | number> {
        const query = this.route.snapshot.queryParamMap;
        return {
            ...(query.get('search') ? { search: query.get('search')! } : {}),
            ...(query.get('page') ? { page: Number(query.get('page')) } : {}),
            ...(query.get('page_size') ? { page_size: Number(query.get('page_size')) } : {}),
            ...(query.get('archived') === 'true' ? { archived: 'true' } : {})
        };
    }

    private returnToCatalog(): void {
        const queryParams = this.returnQueryParams;
        if (Object.keys(queryParams).length) {
            void this.router.navigate(['/products'], { queryParams });
        } else {
            void this.router.navigate(['/products']);
        }
    }

    onTabKeydown(event: KeyboardEvent): void {
        const tablist = (event.currentTarget as HTMLElement | null)?.closest('[role="tablist"]');
        const tabs = Array.from(tablist?.querySelectorAll<HTMLButtonElement>('[role="tab"]') ?? []);
        if (!tabs.length) return;

        const currentIndex = tabs.indexOf(event.currentTarget as HTMLButtonElement);
        let nextIndex = currentIndex;
        if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') nextIndex = 0;
        else if (event.key === 'End') nextIndex = tabs.length - 1;
        else return;

        event.preventDefault();
        const nextTab = tabs[nextIndex];
        nextTab.focus();
        nextTab.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
        nextTab.click();
    }

    onSubmit() {
        if (this.form.invalid) {
            this.form.markAllAsTouched();
            return;
        }

        this.isLoading = true;
        this.variantSaveError = '';
        const formData = {
            ...(this.form.getRawValue() as Record<string, unknown> & { variants?: ProductVariantInput[] }),
            images: this.images
        };

        // Sanitize empty strings to null for UUID fields
        ['category_id', 'brand_id', 'unit_of_measure_id', 'purchase_uom_id'].forEach(f => {
            if (formData[f] === '' || formData[f] === undefined) formData[f] = null;
        });
        // Handle variants separately
        const variantsToSave = formData.variants || [];
        delete formData.variants;

        // Add images to payload
        // We need to send 'images' property which backend expects
        const request = this.isEditMode
            ? this.api.put(`/products/${this.productId}`, formData)
            : this.api.post('/products', formData);

        request.subscribe({
            next: (product: ProductSaveResponse) => {
                const productId = product.id || this.productId;
                this.form.markAsPristine();

                // Save new variants (only for edit mode or after create)
                if (this.isEditMode && variantsToSave.length > 0) {
                    this.saveVariants(productId, variantsToSave);
                } else {
                    this.isLoading = false;

                    if (!this.isEditMode && variantsToSave.length > 0) {
                        // After create, save variants
                        this.saveVariantsAfterCreate(productId, variantsToSave);
                    } else {
                        Swal.fire('Exito', this.isEditMode ? 'Producto actualizado' : 'Producto creado', 'success');
                        this.returnToCatalog();
                    }
                }
            },
            error: (err) => {
                console.error(err);
                this.isLoading = false;
                Swal.fire('Error', err.error?.detail || 'No se pudo guardar el producto', 'error');
            }
        });
    }

    private saveVariantsAfterCreate(productId: string, variants: ProductVariantInput[]) {
        const newVariants = variants.filter((v: ProductVariantInput) => !v.id);
        if (newVariants.length === 0) {
            Swal.fire('Exito', 'Producto creado', 'success');
            this.returnToCatalog();
            return;
        }

        let completed = 0;
        let failures = 0;
        newVariants.forEach((v: ProductVariantInput) => {
            const variantData = this.toVariantPayload(v);
            this.api.post(`/products/${productId}/variants`, variantData).subscribe({
                next: (saved: ProductVariantInput) => {
                    v.id = saved.id;
                    this.variants.at(variants.indexOf(v))?.patchValue({ id: saved.id });
                    completed++;
                    if (completed === newVariants.length) {
                        this.finishVariantSave(productId, failures, 'Producto creado con variantes');
                    }
                },
                error: () => {
                    failures++;
                    completed++;
                    if (completed === newVariants.length) this.finishVariantSave(productId, failures, 'Producto creado con variantes');
                }
            });
        });
    }

    private saveVariants(productId: string, variants: ProductVariantInput[]) {
        const newVariants = variants.filter((v: ProductVariantInput) => !v.id);
        const existingVariants = variants.filter((v: ProductVariantInput) => v.id);

        const total = newVariants.length + existingVariants.length;
        let completed = 0;
        let failures = 0;

        if (total === 0) {
            this.isLoading = false;
            Swal.fire('Exito', 'Producto actualizado', 'success');
            this.returnToCatalog();
            return;
        }

        // Create new
        const finish = (failed: boolean) => {
            if (failed) failures++;
            completed++;
            if (completed === total) this.finishVariantSave(productId, failures, 'Producto actualizado');
        };

        newVariants.forEach((v: ProductVariantInput) => {
            const variantData = this.toVariantPayload(v);
            this.api.post(`/products/${productId}/variants`, variantData).subscribe({
                next: (saved: ProductVariantInput) => {
                    v.id = saved.id;
                    this.variants.at(variants.indexOf(v))?.patchValue({ id: saved.id });
                    finish(false);
                },
                error: () => finish(true)
            });
        });

        // Update existing
        existingVariants.forEach((v: ProductVariantInput) => {
            const { id, ...rawVariantData } = v;
            const variantData = this.toVariantPayload(rawVariantData);
            this.api.put(`/products/${productId}/variants/${id}`, variantData).subscribe({
                next: () => finish(false),
                error: () => finish(true)
            });
        });
    }

    private finishVariantSave(productId: string, failures: number, successMessage: string) {
        this.isLoading = false;
        if (failures > 0) {
            this.productId = productId;
            this.isEditMode = true;
            this.variantSaveError = `${failures} variante(s) no se pudieron guardar. Revisa la pestaña Variantes y vuelve a guardar; las variantes que sí se guardaron se conservaron.`;
            this.activeTab = 'variants';
            this.form.markAsDirty();
            Swal.fire('Guardado parcial', `El producto se guardó, pero ${failures} variante(s) fallaron. Corrige el problema y vuelve a guardar; las variantes ya creadas se conservaron.`, 'warning');
            return;
        }
        this.variantSaveError = '';
        this.form.markAsPristine();
        Swal.fire('Éxito', successMessage, 'success');
        this.returnToCatalog();
    }

    private toVariantPayload(variant: ProductVariantInput): Record<string, unknown> {
        const { color, size, ...payload } = variant;
        const existing = (payload.attributes || {}) as Record<string, unknown>;
        const attributes = { ...existing };
        if (color?.trim()) attributes['color'] = color.trim();
        else delete attributes['color'];
        if (size?.trim()) attributes['size'] = size.trim();
        else delete attributes['size'];
        return { ...payload, attributes };
    }

    getMargin(): number {
        const price = this.form.get('price')?.value || 0;
        const cost = this.form.get('cost')?.value || 0;
        if (price === 0) return 0;
        return ((price - cost) / price) * 100;
    }

    uploadImages(event: Event) {
        const files = (event.target as HTMLInputElement).files;
        if (files && files.length > 0) {
            this.isUploading = true;
            let completed = 0;
            const total = files.length;

            Array.from(files).forEach((file: File) => {
                const formData = new FormData();
                formData.append('file', file);

                this.api.post<{ url: string }>('/upload', formData).subscribe({
                    next: (res) => {
                        this.images.push({ image_url: res.url, order: this.images.length });
                        this.updateMainImage();
                        completed++;
                        if (completed === total) {
                            this.isUploading = false;
                            this.cdr.detectChanges();
                        }
                    },
                    error: (err) => {
                        console.error('Upload error', err);
                        completed++;
                        if (completed === total) {
                            this.isUploading = false;
                            this.cdr.detectChanges();
                        }
                        Swal.fire('Error', 'Error al subir imagen', 'error');
                    }
                });
            });
        }
    }

    removeImage(index: number) {
        this.images.splice(index, 1);
        // Re-order
        this.images.forEach((img, idx) => img.order = idx);
        this.updateMainImage();
    }

    setAsMain(index: number) {
        if (index === 0) return;
        const [img] = this.images.splice(index, 1);
        this.images.unshift(img);
        // Re-order
        this.images.forEach((img, idx) => img.order = idx);
        this.updateMainImage();
    }

    private updateMainImage() {
        if (this.images.length > 0) {
            this.form.patchValue({ image_url: this.images[0].image_url });
        } else {
            this.form.patchValue({ image_url: '' });
        }
    }

    updateEditorField(fieldName: 'description', value: string) {
        this.form.get(fieldName)?.setValue(value);
        this.form.get(fieldName)?.markAsDirty();
    }
}
