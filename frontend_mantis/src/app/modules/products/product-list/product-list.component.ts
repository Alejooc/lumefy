import { Component, OnDestroy, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { AuthService } from '../../../core/services/auth.service';
import { ExportService } from '../../../core/services/export.service';
import { Product, productImageUrl } from '../../../core/services/product.service';
import { PermissionService } from '../../../core/services/permission.service';

interface BulkDeleteBlockedProduct {
    id: string;
    name: string;
    reasons: string[];
}

interface BulkDeleteResponse {
    requested: number;
    deleted: number;
    deleted_ids: string[];
    archived: number;
    archived_ids: string[];
    blocked: BulkDeleteBlockedProduct[];
    not_found: string[];
}

interface BulkRestoreArchivedResponse {
    requested: number;
    restored: number;
    restored_ids: string[];
    not_found: string[];
}

interface BulkPublishResponse {
    requested: number;
    published: number;
    reactivated: number;
    already_published: number;
    not_found: string[];
}

interface ProductPageResponse {
    items: Product[];
    total: number;
    total_catalog?: number;
    page: number;
    page_size: number;
    total_pages: number;
}

@Component({
    selector: 'app-product-list',
    standalone: false,
    templateUrl: './product-list.component.html',
    styleUrls: ['./product-list.component.scss']
})
export class ProductListComponent implements OnInit, OnDestroy {
    private apiService = inject(ApiService);
    private swal = inject(SweetAlertService);
    private auth = inject(AuthService);
    private cdr = inject(ChangeDetectorRef);
    private exportService = inject(ExportService);
    private permissions = inject(PermissionService);
    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private loadRequestId = 0;
    private searchTimer: ReturnType<typeof setTimeout> | undefined;

    products: Product[] = [];
    isLoading = false;
    loadError = false;
    searchQuery = '';
    selectedBrandId = '';
    selectedBrandName = '';
    selectedSupplierId = '';
    selectedSupplierName = '';
    selectedProductIds = new Set<string>();
    page = 1;
    // Fifty rows keeps the admin table responsive while preserving the
    // existing pagination and the optional 100-row choice for bulk review.
    pageSize = 50;
    totalProducts = 0;
    totalCatalogProducts = 0;
    totalPages = 0;
    showArchived = false;

    currencySymbol = '$';

    get canManageInventory(): boolean {
        return this.permissions.hasPermission('manage_inventory');
    }

    get canPublishToStorefront(): boolean {
        return this.permissions.hasPermission('manage_storefront_content');
    }

    get catalogReturnParams(): Record<string, string | number> {
        return {
            ...(this.searchQuery.trim() ? { search: this.searchQuery.trim() } : {}),
            ...(this.selectedBrandId ? { brand_id: this.selectedBrandId, brand_name: this.selectedBrandName } : {}),
            ...(this.selectedSupplierId ? { supplier_id: this.selectedSupplierId, supplier_name: this.selectedSupplierName } : {}),
            page: this.page,
            page_size: this.pageSize,
            ...(this.showArchived ? { archived: 'true' } : {})
        };
    }

    displayImageUrl(value: string | null | undefined): string {
        return productImageUrl(value);
    }

    ngOnInit(): void {
        const query = this.route.snapshot.queryParamMap;
        this.searchQuery = query.get('search') || '';
        this.selectedBrandId = query.get('brand_id') || '';
        this.selectedBrandName = query.get('brand_name') || '';
        this.selectedSupplierId = query.get('supplier_id') || '';
        this.selectedSupplierName = query.get('supplier_name') || 'Proveedor seleccionado';
        if (this.selectedBrandId && !this.selectedBrandName) {
            const brandId = this.selectedBrandId;
            this.apiService.get<{ name: string }>('/brands/' + brandId).subscribe({
                next: brand => { if (this.selectedBrandId === brandId) this.selectedBrandName = brand.name; this.cdr.markForCheck(); },
                error: () => { if (this.selectedBrandId === brandId) this.selectedBrandName = 'Marca seleccionada'; this.cdr.markForCheck(); }
            });
        }
        this.page = Math.max(1, Number(query.get('page')) || 1);
        const requestedPageSize = Number(query.get('page_size'));
        if ([25, 50, 100].includes(requestedPageSize)) this.pageSize = requestedPageSize;
        this.showArchived = query.get('archived') === 'true';
        this.auth.currentCompany.subscribe(company => {
            if (company && company.currency_symbol) {
                this.currencySymbol = company.currency_symbol;
                this.cdr.detectChanges();
            }
        });

        this.loadProducts();
    }

    loadProducts() {
        const requestId = ++this.loadRequestId;
        this.isLoading = true;
        this.loadError = false;
        const params: Record<string, string | number> = {
            page: this.page,
            page_size: this.pageSize
        };
        if (this.searchQuery.trim()) {
            params['search'] = this.searchQuery.trim();
        }
        if (this.selectedBrandId) params['brand_id'] = this.selectedBrandId;
        if (this.showArchived) {
            params['archived_only'] = 'true';
        }
        this.apiService.get<ProductPageResponse>('/products/paged', params).subscribe({
            next: (data) => {
                if (requestId !== this.loadRequestId) return;
                this.products = data.items;
                this.totalProducts = data.total;
                this.totalCatalogProducts = data.total_catalog ?? data.total;
                this.totalPages = data.total_pages;
                this.page = data.page;
                this.isLoading = false;
                this.cdr.detectChanges();
            },
            error: (err) => {
                if (requestId !== this.loadRequestId) return;
                console.error('Error loading products', err);
                this.isLoading = false;
                this.loadError = true;
                this.cdr.detectChanges();
            }
        });
    }

    onSearchInput(): void {
        this.loadRequestId++;
        this.isLoading = true;
        this.loadError = false;
        this.clearSelection();
        clearTimeout(this.searchTimer);
        this.searchTimer = setTimeout(() => this.onSearch(), 300);
    }

    ngOnDestroy(): void {
        clearTimeout(this.searchTimer);
        this.loadRequestId++;
    }

    onSearch() {
        clearTimeout(this.searchTimer);
        this.clearSelection();
        this.page = 1;
        this.updateCatalogUrl();
        this.loadProducts();
    }

    clearBrandFilter(): void {
        this.selectedBrandId = '';
        this.selectedBrandName = '';
        this.page = 1;
        this.updateCatalogUrl();
        this.loadProducts();
    }

    toggleArchivedView(): void {
        if (this.isLoading) {
            return;
        }
        this.showArchived = !this.showArchived;
        this.page = 1;
        this.clearSelection();
        this.updateCatalogUrl();
        this.loadProducts();
    }

    restoreArchivedProducts(): void {
        if (!this.showArchived || !this.totalProducts || this.isLoading) {
            return;
        }

        const selectedIds = Array.from(this.selectedProductIds);
        const scopeText = selectedIds.length
            ? `Se activarán los ${selectedIds.length} productos seleccionados.`
            : `Se activarán los ${this.totalProducts} productos archivados.`;
        this.swal
            .confirm(
                '¿Activar productos archivados?',
                `${scopeText} Volverán al catálogo activo junto con sus variantes.`
            )
            .then((result) => {
                if (!result.isConfirmed) {
                    return;
                }

                this.isLoading = true;
                const body = selectedIds.length ? { product_ids: selectedIds } : {};
                this.apiService.post<BulkRestoreArchivedResponse>('/products/bulk-restore-archived', body).subscribe({
                    next: (response) => {
                        this.clearSelection();
                        this.showArchived = false;
                        this.page = 1;
                        this.updateCatalogUrl();
                        this.isLoading = false;
                        const missingText = response.not_found.length
                            ? ` ${response.not_found.length} no estaban archivados.`
                            : '';
                        this.swal.success(
                            'Productos activados',
                            `${response.restored} producto(s) volvieron al catálogo activo.${missingText}`
                        );
                        this.loadProducts();
                    },
                    error: (err) => {
                        console.error('Error restoring archived products', err);
                        this.isLoading = false;
                        const detail = err?.error?.detail;
                        this.swal.error(
                            'No se pudieron activar los productos',
                            typeof detail === 'string' ? detail : 'Intenta nuevamente.'
                        );
                        this.cdr.detectChanges();
                    }
                });
            });
    }

    deleteArchivedProducts(productIds?: string[]): void {
        if (!this.showArchived || !this.totalProducts || this.isLoading) {
            return;
        }

        const ids = productIds ?? Array.from(this.selectedProductIds);
        const scopeText = ids.length
            ? `Se eliminarán definitivamente los ${ids.length} productos seleccionados.`
            : `Se eliminarán definitivamente los ${this.totalProducts} productos archivados.`;
        this.swal
            .confirm(
                '¿Eliminar definitivamente productos archivados?',
                `${scopeText} Solo se eliminarán físicamente los productos sin relaciones protegidas. Los que tengan ventas, compras, facturas, inventario u otra trazabilidad se conservarán y aparecerán como bloqueados.`
            )
            .then((result) => {
                if (!result.isConfirmed) {
                    return;
                }

                this.isLoading = true;
                this.deleteArchivedBatch(
                    ids.length ? ids : null,
                    0,
                    [],
                    this.emptyBulkDeleteResponse()
                );
            });
    }

    private emptyBulkDeleteResponse(): BulkDeleteResponse {
        return {
            requested: 0,
            deleted: 0,
            deleted_ids: [],
            archived: 0,
            archived_ids: [],
            blocked: [],
            not_found: []
        };
    }

    private mergeBulkDeleteResponse(target: BulkDeleteResponse, response: BulkDeleteResponse): void {
        target.requested += response.requested;
        target.deleted += response.deleted;
        target.deleted_ids.push(...response.deleted_ids);
        target.archived += response.archived;
        target.archived_ids.push(...response.archived_ids);
        target.blocked.push(...response.blocked);
        target.not_found.push(...response.not_found);
    }

    private deleteArchivedBatch(
        productIds: string[] | null,
        offset: number,
        excludedIds: string[],
        aggregate: BulkDeleteResponse
    ): void {
        const batchSize = 25;
        const body: {
            product_ids?: string[];
            purge_inventory: boolean;
            exclude_product_ids?: string[];
            limit?: number;
        } = { purge_inventory: true };

        if (productIds) {
            body.product_ids = productIds.slice(offset, offset + batchSize);
        } else {
            body.limit = batchSize;
            if (excludedIds.length) {
                body.exclude_product_ids = excludedIds;
            }
        }

        this.apiService.post<BulkDeleteResponse>('/products/bulk-delete-archived', body).subscribe({
            next: (response) => {
                this.mergeBulkDeleteResponse(aggregate, response);
                const nextExcludedIds = Array.from(new Set([
                    ...excludedIds,
                    ...response.blocked.map((item) => item.id),
                    ...response.not_found
                ]));
                const nextOffset = productIds
                    ? offset + (body.product_ids?.length ?? 0)
                    : offset;
                const hasNextBatch = productIds
                    ? nextOffset < productIds.length
                    : response.requested > 0;

                if (hasNextBatch) {
                    this.deleteArchivedBatch(productIds, nextOffset, nextExcludedIds, aggregate);
                    return;
                }

                this.clearSelection();
                this.showBulkDeleteResult(aggregate, 'Eliminación definitiva');
            },
            error: (err) => {
                console.error('Error permanently deleting archived products', err);
                const detail = err?.error?.detail;
                this.swal.error(
                    'No se pudieron eliminar definitivamente',
                    typeof detail === 'string' ? detail : 'Intenta nuevamente.'
                );
                this.isLoading = false;
                this.cdr.detectChanges();
            }
        });
    }

    onPageSizeChange(value: number | string): void {
        const nextPageSize = Number(value);
        if (!Number.isFinite(nextPageSize) || nextPageSize < 1 || nextPageSize > 100) {
            return;
        }
        this.pageSize = nextPageSize;
        this.page = 1;
        this.clearSelection();
        this.updateCatalogUrl();
        this.loadProducts();
    }

    goToPage(page: number): void {
        if (page < 1 || page > this.totalPages || page === this.page || this.isLoading) {
            return;
        }
        this.page = page;
        this.updateCatalogUrl();
        this.loadProducts();
    }

    private updateCatalogUrl(): void {
        void this.router.navigate([], {
            relativeTo: this.route,
            queryParams: this.catalogReturnParams,
            replaceUrl: true
        });
    }

    get pageNumbers(): number[] {
        const maxVisiblePages = 7;
        if (this.totalPages <= maxVisiblePages) {
            return Array.from({ length: this.totalPages }, (_, index) => index + 1);
        }

        let start = Math.max(1, this.page - 3);
        const end = Math.min(this.totalPages, start + maxVisiblePages - 1);
        start = Math.max(1, end - maxVisiblePages + 1);
        return Array.from({ length: end - start + 1 }, (_, index) => start + index);
    }

    get firstVisibleProduct(): number {
        return this.totalProducts ? ((this.page - 1) * this.pageSize) + 1 : 0;
    }

    get lastVisibleProduct(): number {
        return Math.min(this.page * this.pageSize, this.totalProducts);
    }

    isSelected(productId: string | undefined): boolean {
        return Boolean(productId && this.selectedProductIds.has(productId));
    }

    get selectedCount(): number {
        return this.selectedProductIds.size;
    }

    allVisibleSelected(): boolean {
        return this.products.length > 0 && this.products.every((product) => this.isSelected(product.id));
    }

    someVisibleSelected(): boolean {
        return this.products.some((product) => this.isSelected(product.id)) && !this.allVisibleSelected();
    }

    toggleSelection(productId: string | undefined, checked: boolean): void {
        if (!productId) {
            return;
        }
        if (checked) {
            this.selectedProductIds.add(productId);
        } else {
            this.selectedProductIds.delete(productId);
        }
    }

    toggleAllVisible(checked: boolean): void {
        this.products.forEach((product) => {
            if (!product.id) {
                return;
            }
            if (checked) {
                this.selectedProductIds.add(product.id);
            } else {
                this.selectedProductIds.delete(product.id);
            }
        });
    }

    clearSelection(): void {
        this.selectedProductIds.clear();
    }

    getTypeLabel(type: string): string {
        switch (type) {
            case 'STORABLE': return 'Almacenable';
            case 'CONSUMABLE': return 'Consumible';
            case 'SERVICE': return 'Servicio';
            default: return type || 'Almacenable';
        }
    }

    getTypeBadgeClass(type: string): string {
        switch (type) {
            case 'STORABLE': return 'badge bg-primary';
            case 'CONSUMABLE': return 'badge bg-warning text-dark';
            case 'SERVICE': return 'badge bg-info';
            default: return 'badge bg-secondary';
        }
    }

    deleteProduct(id: string) {
        if (this.showArchived) {
            this.deleteArchivedProducts([id]);
            return;
        }

        const name = this.products.find(product => product.id === id)?.name;
        this.swal.confirmDelete(name ? `el producto «${name}»` : 'este producto').then((confirmed) => {
            if (confirmed) {
                this.isLoading = true;
                this.apiService.delete(`/products/${id}`).subscribe({
                    next: () => {
                        this.swal.success('Eliminado', 'Producto eliminado correctamente.');
                        this.loadProducts();
                    },
                    error: (err) => {
                        console.error('Error deleting product', err);
                        const detail = err?.error?.detail;
                        this.swal.error(
                            'No se pudo eliminar',
                            typeof detail === 'string' ? detail : 'El producto tiene relaciones que deben conservarse.'
                        );
                        this.isLoading = false;
                        this.cdr.detectChanges();
                    }
                });
            }
        });
    }

    deleteSelected(): void {
        const productIds = Array.from(this.selectedProductIds);
        if (!productIds.length) {
            return;
        }

        this.swal
            .confirm(
                '¿Eliminar productos seleccionados?',
                `Se retirarán ${productIds.length} producto(s) del catálogo. Los productos con ventas, compras, facturas, inventario u otra trazabilidad se conservarán para proteger el historial.`
            )
            .then((result) => {
                if (!result.isConfirmed) {
                    return;
                }

                this.isLoading = true;
                this.apiService
                    .post<BulkDeleteResponse>('/products/bulk-delete', { product_ids: productIds })
                    .subscribe({
                        next: (response) => {
                            this.clearSelection();
                            this.showBulkDeleteResult(response);
                        },
                        error: (err) => {
                            console.error('Error deleting selected products', err);
                            const detail = err?.error?.detail;
                            this.swal.error(
                                'No se pudo completar el borrado',
                                typeof detail === 'string' ? detail : 'Intenta nuevamente.'
                            );
                            this.isLoading = false;
                            this.cdr.detectChanges();
                        }
                    });
            });
    }

    archiveSelected(): void {
        const productIds = Array.from(this.selectedProductIds);
        if (!productIds.length || this.isLoading || !this.canManageInventory) return;

        this.swal.confirm(
            '¿Archivar productos seleccionados?',
            `Se ocultarán ${productIds.length} producto(s) del catálogo, las ventas y la tienda. El historial y las existencias se conservarán y podrás reactivarlos desde «Ver archivados».`
        ).then((result) => {
            if (!result.isConfirmed) return;
            this.isLoading = true;
            this.apiService.post<{ archived: number; not_found: string[] }>('/products/bulk-archive', {
                product_ids: productIds
            }).subscribe({
                next: (response) => {
                    this.clearSelection();
                    this.isLoading = false;
                    this.swal.success('Productos archivados', `${response.archived} producto(s) archivado(s).`);
                    this.loadProducts();
                },
                error: (err) => {
                    const detail = err?.error?.detail;
                    this.swal.error('No se pudieron archivar los productos',
                        typeof detail === 'string' ? detail : 'Intenta nuevamente.');
                    this.isLoading = false;
                    this.cdr.detectChanges();
                }
            });
        });
    }

    deleteAllProducts(): void {
        if (!this.totalCatalogProducts || this.isLoading) {
            return;
        }

        this.swal.input({
            title: '¿Vaciar todo el catálogo?',
            text: `Se eliminarán físicamente los ${this.totalCatalogProducts} producto(s) de todo el catálogo, incluidos archivados y productos que no aparecen en esta página. También se eliminarán variantes, imágenes, existencias y líneas relacionadas de ventas, compras y facturas. Los encabezados de esos documentos se conservarán, pero esta acción NO se puede deshacer. Escribe BORRAR TODO para confirmar.`,
            input: 'text',
            inputPlaceholder: 'BORRAR TODO',
            showCancelButton: true,
            confirmButtonText: 'Vaciar catálogo',
            cancelButtonText: 'Cancelar',
            confirmButtonColor: '#dc3545',
            inputValidator: (value) => value?.trim() === 'BORRAR TODO'
                ? undefined
                : 'Escribe exactamente BORRAR TODO para continuar.'
        }).then((result) => {
            if (!result.isConfirmed) {
                return;
            }

            this.isLoading = true;
            this.apiService.post<BulkDeleteResponse>('/products/purge-all', { confirmation: 'PURGE_CATALOG' }).subscribe({
                next: (response) => {
                    this.clearSelection();
                    this.page = 1;
                    this.showBulkDeleteResult(response, 'Catálogo vaciado');
                },
                error: (err) => {
                    console.error('Error purging all products', err);
                    const detail = err?.error?.detail;
                    this.swal.error(
                        'No se pudo vaciar el catálogo',
                        typeof detail === 'string' ? detail : 'Intenta nuevamente.'
                    );
                    this.isLoading = false;
                    this.cdr.detectChanges();
                }
            });
        });
        }

    publishToEcommerce(): void {
        if (this.isLoading || !this.totalProducts || !this.canPublishToStorefront) {
            return;
        }

        const selectedIds = Array.from(this.selectedProductIds);
        const scopeText = selectedIds.length
            ? `Se publicarán los ${selectedIds.length} productos seleccionados.`
            : `Se publicarán los ${this.totalProducts} productos activos del catálogo.`;
        this.swal
            .confirm(
                '¿Publicar productos en ecommerce?',
                `${scopeText} Los que ya estén publicados se conservarán y no se duplicarán.`
            )
            .then((result) => {
                if (!result.isConfirmed) {
                    return;
                }

                this.isLoading = true;
                const body = selectedIds.length ? { product_ids: selectedIds } : {};
                this.apiService.post<BulkPublishResponse>('/products/bulk-publish', body).subscribe({
                    next: (response) => {
                        this.clearSelection();
                        this.isLoading = false;
                        this.swal.success(
                            'Productos publicados',
                            `${response.published} producto(s) listos en ecommerce. ${response.already_published} ya estaban publicados.`
                        );
                        this.loadProducts();
                    },
                    error: (err) => {
                        this.isLoading = false;
                        const detail = err?.error?.detail;
                        this.swal.error(
                            'No se pudieron publicar los productos',
                            typeof detail === 'string' ? detail : 'Intenta nuevamente.'
                        );
                        this.cdr.detectChanges();
                    }
                });
            });
    }

    private showBulkDeleteResult(response: BulkDeleteResponse, partialTitle = 'Borrado parcial'): void {
        if (response.blocked.length || response.not_found.length) {
            const examples = response.blocked
                .slice(0, 3)
                .map((item) => `${item.name}: ${item.reasons.join(', ')}`)
                .join(' | ');
            const details = [
                `Eliminados definitivamente: ${response.deleted}.`,
                response.archived ? `Archivados por historial: ${response.archived}.` : '',
                `Conservados por seguridad: ${response.blocked.length}.`,
                response.not_found.length ? `No encontrados: ${response.not_found.length}.` : '',
                examples ? `Ejemplos: ${examples}.` : ''
            ]
                .filter(Boolean)
                .join(' ');
            this.swal.warning(partialTitle, details);
        } else {
            const archivedText = response.archived
                ? ` ${response.archived} producto(s) fueron archivados para conservar ventas, facturas e inventario.`
                : '';
            this.swal.success('Productos eliminados', `${response.deleted} producto(s) eliminado(s) correctamente.${archivedText}`);
        }
        this.loadProducts();
    }

    trackByFn(index: number, item: Product): string | undefined {
        void index;
        return item.id;
    }

    exportData(format: 'excel' | 'csv') {
        const params: Record<string, string> = {};
        if (this.searchQuery) params['search'] = this.searchQuery;
        this.exportService.download('/products/export', format, params);
    }
}
