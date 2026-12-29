import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { EcommerceContextService } from 'src/app/core/services/ecommerce-context.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { Storefront, StorefrontAdminService, StorefrontPublishableProduct } from 'src/app/core/services/storefront-admin.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';

@Component({
  selector: 'app-ecommerce-products',
  standalone: true,
  imports: [PanelTableDirective, PanelPaginationComponent, PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule],
  templateUrl: './ecommerce-products.component.html',
  styleUrls: ['./ecommerce-shared.component.scss', './ecommerce-products.component.scss']
})
export class EcommerceProductsComponent implements OnInit {
  private readonly storefrontService = inject(StorefrontAdminService);
  private readonly context = inject(EcommerceContextService);
  private readonly permissions = inject(PermissionService);
  private readonly swal = inject(SweetAlertService);

  storefront: Storefront | null = null;
  products: StorefrontPublishableProduct[] = [];
  selectedIds = new Set<string>();
  search = '';
  private appliedSearch = '';
  private request = 0;
  page = 0;
  readonly pageSize = 25;
  hasNext = false;
  loading = true;
  publishing = false;
  errorMessage = '';

  ngOnInit(): void {
    if (!this.permissions.hasPermission('manage_storefront_content')) {
      this.loading = false;
      this.errorMessage = 'Necesitas permiso para administrar el contenido de la tienda.';
      return;
    }
    this.load();
  }

  get filteredProducts(): StorefrontPublishableProduct[] {
    return this.products;
  }

  get hasSearch(): boolean { return !!this.appliedSearch; }

  get unpublishedCount(): number {
    return this.products.filter((product) => !product.is_published).length;
  }

  get selectedUnpublishedCount(): number {
    return this.selectedIds.size;
  }

  get allVisibleSelected(): boolean {
    const available = this.filteredProducts.filter((product) => !product.is_published);
    return available.length > 0 && available.every((product) => this.selectedIds.has(product.id));
  }

  load(): void {
    this.loading = true;
    this.errorMessage = '';
    this.storefrontService.getStorefronts().subscribe({
      next: (storefronts) => {
        const id = this.context.resolveSelectedStorefront(storefronts);
        this.storefront = storefronts.find((item) => item.id === id) || null;
        if (!this.storefront) {
          this.products = [];
          this.loading = false;
          this.errorMessage = 'Crea una tienda para empezar a publicar productos.';
          return;
        }
        this.loadProducts();
      },
      error: (error) => {
        this.loading = false;
        this.errorMessage = error?.error?.detail || 'No se pudo cargar la tienda.';
      }
    });
  }

  loadProducts(): void {
    if (!this.storefront) return;
    const request = ++this.request;
    this.loading = true;
    this.errorMessage = '';
    this.storefrontService.getEcommercePublishableProducts(this.storefront.id, {
      search: this.appliedSearch, skip: this.page * this.pageSize, limit: this.pageSize + 1
    }).subscribe({
      next: (products) => {
        if (request !== this.request) return;
        this.hasNext = products.length > this.pageSize;
        this.products = products.slice(0, this.pageSize);
        this.loading = false;
      },
      error: (error) => {
        if (request !== this.request) return;
        this.loading = false;
        this.errorMessage = error?.error?.detail || 'No se pudo cargar el catálogo publicable.';
      }
    });
  }

  searchProducts(): void {
    this.appliedSearch = this.search.trim();
    this.page = 0;
    this.loadProducts();
  }

  changePage(delta: number): void {
    if (this.loading || this.page + delta < 0 || (delta > 0 && !this.hasNext)) return;
    this.page += delta;
    this.loadProducts();
  }

  toggleProduct(product: StorefrontPublishableProduct): void {
    if (product.is_published) return;
    if (this.selectedIds.has(product.id)) this.selectedIds.delete(product.id);
    else this.selectedIds.add(product.id);
  }

  toggleVisibleProducts(): void {
    const availableIds = this.filteredProducts.filter((product) => !product.is_published).map((product) => product.id);
    if (this.allVisibleSelected) availableIds.forEach((id) => this.selectedIds.delete(id));
    else availableIds.forEach((id) => this.selectedIds.add(id));
  }

  async publishSelected(): Promise<void> {
    const storefront = this.storefront;
    const productIds = [...this.selectedIds];
    if (!storefront || !productIds.length || this.publishing || !this.permissions.hasPermission('manage_storefront_content')) return;

    const result = await this.swal.confirm(
      'Publicar productos en la tienda',
      `Se publicarán ${productIds.length} producto(s) en ${storefront.name}. Podrán aparecer en la tienda online.`
    );
    if (!result.isConfirmed) return;

    this.publishing = true;
    this.storefrontService.publishProductsToStorefront(storefront.id, productIds).subscribe({
      next: () => {
        this.publishing = false;
        this.selectedIds.clear();
        this.swal.success('Productos publicados', `${productIds.length} producto(s) quedaron disponibles para la tienda.`);
        this.load();
      },
      error: (error) => {
        this.publishing = false;
        this.swal.error('No se pudieron publicar', error?.error?.detail || 'Inténtalo de nuevo.');
      }
    });
  }
}
