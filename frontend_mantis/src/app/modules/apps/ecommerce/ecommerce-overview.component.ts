import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { EcommerceContextService } from 'src/app/core/services/ecommerce-context.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { StoreCollection, StorefrontDomain, StorefrontReadiness, StorefrontOperationException, StorefrontAdminService, StorefrontOperationExceptions, StorePaymentGateway, Storefront, StoreNavigationItem } from 'src/app/core/services/storefront-admin.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';

@Component({
  selector: 'app-ecommerce-overview',
  standalone: true,
  imports: [PanelActionDirective, PanelHeaderComponent, CommonModule, RouterLink],
  templateUrl: './ecommerce-overview.component.html',
  styleUrls: ['./ecommerce-shared.component.scss', './ecommerce-overview.component.scss']
})
export class EcommerceOverviewComponent implements OnInit {
  private storefrontService = inject(StorefrontAdminService);
  private context = inject(EcommerceContextService);
  private permissions = inject(PermissionService);
  private swal = inject(SweetAlertService);

  loading = false;
  storefronts: Storefront[] = [];
  selectedStorefrontId = '';
  collections: StoreCollection[] = [];
  navigationItems: StoreNavigationItem[] = [];
  paymentGateways: StorePaymentGateway[] = [];
  publishedCount = 0;
  domains: StorefrontDomain[] = [];
  readiness: StorefrontReadiness | null = null;
  operationExceptions: StorefrontOperationExceptions = {
    storefront_exceptions: [], integration_failures: [], storefront_exception_count: 0, integration_failure_count: 0
  };
  exceptionsLoading = false;
  exceptionLoadError: string | null = null;
  metricErrors: Array<{ key: StorefrontMetricKey; label: string; message: string }> = [];
  private metricGeneration = 0;
  private pendingMetricRequests = 0;

  ngOnInit(): void {
    if (!this.permissions.hasPermission('view_storefront')) {
      this.swal.error('Sin permiso', 'No puedes administrar ecommerce.');
      return;
    }
    this.loadData();
  }

  get selectedStorefront(): Storefront | null {
    return this.storefronts.find((item) => item.id === this.selectedStorefrontId) || null;
  }

  get canViewSales(): boolean {
    return this.permissions.hasPermission('view_sales');
  }

  get canResolveStorefrontExceptions(): boolean {
    return this.permissions.hasPermission('manage_storefront');
  }

  get visibleCollectionsCount(): number {
    return this.collections.filter((collection) => collection.is_visible).length;
  }

  get visibleNavigationCount(): number {
    return this.navigationItems.filter((item) => item.is_visible).length;
  }

  get activePaymentGatewaysCount(): number {
    return this.paymentGateways.filter((gateway) => gateway.is_enabled).length;
  }

  get sandboxPaymentGatewaysCount(): number {
    return this.paymentGateways.filter((gateway) => gateway.is_enabled && gateway.is_sandbox).length;
  }

  get verifiedDomainsCount(): number {
    return this.domains.filter((domain) => domain.is_verified).length;
  }

  get registeredDomainsCount(): number {
    return this.domains.length;
  }

  get paymentGatewaySummary(): string {
    const activeGateways = this.paymentGateways.filter((gateway) => gateway.is_enabled);
    if (!activeGateways.length) {
      return 'Aún no hay métodos activos';
    }

    return activeGateways.slice(0, 2).map((gateway) => gateway.display_name).join(' · ');
  }

  get setupChecks(): SetupCheck[] {
    const storefront = this.selectedStorefront;
    const publishedProducts = this.readiness?.published_products ?? this.publishedCount;
    const productionGateways = this.readiness?.production_payment_gateways
      ?? this.paymentGateways.filter((gateway) => gateway.is_enabled && !gateway.is_sandbox).length;

    return [
      {
        label: 'Tienda configurada',
        detail: storefront?.is_enabled
          ? this.verifiedDomainsCount ? 'Dominio verificado; lista para recibir visitas' : 'Habilitada; configura o verifica el dominio'
          : 'Revisa los datos principales',
        done: Boolean(storefront?.is_enabled),
        route: '/apps/ecommerce/store',
        requiredPermission: 'manage_storefront',
        icon: 'ti ti-building-store'
      },
      {
        label: 'Catálogo publicado',
        detail: publishedProducts ? `${publishedProducts} producto${publishedProducts === 1 ? '' : 's'} visible${publishedProducts === 1 ? '' : 's'}` : 'Publica tu primer producto',
        done: publishedProducts > 0,
        route: '/apps/ecommerce/products',
        requiredPermission: 'manage_storefront_content',
        icon: 'ti ti-package'
      },
      {
        label: 'Cobros configurados',
        detail: productionGateways
          ? `${productionGateways} método${productionGateways === 1 ? '' : 's'} de producción activo${productionGateways === 1 ? '' : 's'}`
          : this.sandboxPaymentGatewaysCount ? 'Solo hay métodos de prueba; configura producción' : 'Configura un método de pago de producción',
        done: productionGateways > 0,
        route: '/apps/ecommerce/payments',
        requiredPermission: 'manage_storefront_payments',
        icon: 'ti ti-credit-card'
      },
      {
        label: 'Envíos preparados',
        detail: storefront?.fulfillment_warehouse_id ? 'Bodega de despacho asignada' : 'Asigna una bodega de despacho',
        done: Boolean(storefront?.fulfillment_warehouse_id),
        route: '/apps/ecommerce/logistics',
        requiredPermission: 'manage_storefront',
        icon: 'ti ti-truck-delivery'
      },
      {
        label: 'Diseño y navegación',
        detail: this.visibleNavigationCount ? `${this.visibleNavigationCount} enlace${this.visibleNavigationCount === 1 ? '' : 's'} en tu tienda` : 'Organiza el menú de tu tienda',
        done: this.visibleNavigationCount > 0,
        route: '/apps/ecommerce/design',
        requiredPermission: 'manage_storefront_content',
        icon: 'ti ti-palette'
      }
    ];
  }

  get setupProgress(): number {
    const checks = this.setupChecks;
    if (!checks.length) {
      return 0;
    }

    return Math.round((checks.filter((check) => check.done).length / checks.length) * 100);
  }

  canAccessSetupCheck(check: SetupCheck): boolean {
    return this.permissions.hasPermission(check.requiredPermission);
  }

  get readinessIssueActions(): Array<{ issue: string; route: string; permission: string }> {
    return (this.readiness?.issues || []).map((issue) => {
      const normalized = issue.toLocaleLowerCase();
      if (normalized.includes('dominio')) {
        return { issue, route: '/apps/ecommerce/store', permission: 'manage_storefront' };
      }
      if (normalized.includes('bodega') || normalized.includes('despacho')) {
        return { issue, route: '/apps/ecommerce/logistics', permission: 'manage_storefront' };
      }
      if (normalized.includes('sandbox') || normalized.includes('pasarela') || normalized.includes('pago')) {
        return { issue, route: '/apps/ecommerce/payments', permission: 'manage_storefront_payments' };
      }
      if (normalized.includes('stock')) {
        return { issue, route: '/inventory', permission: 'manage_inventory' };
      }
      if (normalized.includes('producto')) {
        return { issue, route: '/apps/ecommerce/products', permission: 'manage_storefront_content' };
      }
      return { issue, route: '/apps/ecommerce/store', permission: 'manage_storefront' };
    });
  }

  canResolveReadinessIssue(action: { permission: string }): boolean {
    return this.permissions.hasPermission(action.permission);
  }

  loadData(): void {
    const generation = ++this.metricGeneration;
    this.pendingMetricRequests = 0;
    this.loading = true;
    this.metricErrors = [];
    this.loadOperationExceptions(generation);
    this.storefrontService.getStorefronts().subscribe({
      next: (storefronts) => {
        if (generation !== this.metricGeneration) return;
        this.storefronts = storefronts;
        this.selectedStorefrontId = this.context.resolveSelectedStorefront(storefronts);
        this.resetStorefrontMetrics();
        if (!this.selectedStorefrontId) {
          this.completeLoading();
          this.collections = [];
          this.navigationItems = [];
          this.paymentGateways = [];
          this.publishedCount = 0;
        this.domains = [];
          this.readiness = null;
          return;
        }
        this.loadStorefrontMetrics();
      },
      error: (err) => {
        if (generation !== this.metricGeneration) return;
        this.completeLoading();
        this.swal.error('Error', err?.error?.detail || 'No se pudo cargar ecommerce.');
      }
    });
  }

  private loadOperationExceptions(generation: number): void {
    this.exceptionsLoading = true;
    this.exceptionLoadError = null;
    this.storefrontService.getOperationExceptions().subscribe({
      next: (data) => {
        if (generation !== this.metricGeneration) return;
        this.operationExceptions = data;
        this.exceptionsLoading = false;
      },
      error: () => {
        if (generation !== this.metricGeneration) return;
        this.exceptionsLoading = false;
        this.exceptionLoadError = 'No se pudieron cargar las excepciones de operación.';
      }
    });
  }

  retryOperationExceptions(): void {
    this.loadOperationExceptions(this.metricGeneration);
  }

  async resolveLatePaymentAlert(exception: StorefrontOperationException): Promise<void> {
    if (!this.canResolveStorefrontExceptions || !exception.audit_event_id || !exception.manual_resolution_required) return;
    const result = await this.swal.input({
      title: 'Cerrar alerta de pago tardío',
      text: 'Registra qué verificaste con el proveedor. Esto solo cierra la alerta; no cambia el pedido, el pago ni el inventario.',
      input: 'textarea',
      inputLabel: 'Nota de resolución',
      inputPlaceholder: 'Ej.: transacción verificada con el proveedor; pedido remitido a revisión comercial.',
      inputAttributes: { maxlength: '2000' },
      inputValidator: (value) => typeof value === 'string' && value.trim().length >= 12
        ? undefined
        : 'Escribe una nota de al menos 12 caracteres.',
      showCancelButton: true,
      confirmButtonText: 'Cerrar alerta',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: 'var(--bs-primary)',
    });
    if (!result.isConfirmed || typeof result.value !== 'string') return;

    this.storefrontService.resolveLatePaymentAlert(exception.audit_event_id, result.value.trim()).subscribe({
      next: () => {
        this.swal.success('Alerta cerrada', 'La resolución quedó registrada en la auditoría.');
        this.retryOperationExceptions();
      },
      error: (err) => this.swal.error('No se pudo cerrar la alerta', err?.error?.detail || 'Inténtalo de nuevo.'),
    });
  }

  exceptionLabel(exception: StorefrontOperationException): string {
    if (exception.kind === 'INTEGRATION_SYNC_FAILED') return `Integración · ${exception.source_name || 'Sin origen'}`;
    return exception.sale_id ? `Pedido #${exception.sale_id.slice(0, 8)}` : 'Pedido ecommerce';
  }

  private loadStorefrontMetrics(): void {
    const generation = this.metricGeneration;
    const storeId = this.selectedStorefrontId;
    const requests: Record<StorefrontMetricKey, () => void> = {
      collections: () => this.loadMetric('collections', 'Colecciones', generation, storeId, this.storefrontService.getCollections(storeId), (value) => this.collections = value),
      gateways: () => this.loadMetric('gateways', 'Métodos de pago', generation, storeId, this.storefrontService.getPaymentGateways(storeId), (value) => this.paymentGateways = value),
      products: () => this.loadMetric('products', 'Productos publicados', generation, storeId, this.storefrontService.getPublishedProducts(storeId), (value) => this.publishedCount = value.length),
      navigation: () => this.loadMetric('navigation', 'Navegación', generation, storeId, this.storefrontService.getNavigation(storeId), (value) => this.navigationItems = value),
      domains: () => this.loadMetric('domains', 'Dominios', generation, storeId, this.storefrontService.getDomains(storeId), (value) => this.domains = value),
      readiness: () => this.loadMetric('readiness', 'Preparación para vender', generation, storeId, this.storefrontService.getReadiness(storeId), (value) => this.readiness = value)
    };
    this.pendingMetricRequests = Object.keys(requests).length;
    this.loading = true;
    (Object.keys(requests) as StorefrontMetricKey[]).forEach((key) => requests[key]());
  }

  retryMetric(key: StorefrontMetricKey): void {
    if (this.loading || !this.selectedStorefrontId) return;
    const error = this.metricErrors.find((item) => item.key === key);
    if (!error) return;
    const generation = this.metricGeneration;
    const storeId = this.selectedStorefrontId;
    this.pendingMetricRequests = 1;
    this.loading = true;
    const onError = (message: string) => this.metricErrors = this.metricErrors.map((item) => item.key === key ? { ...item, message } : item);
    const onSuccess = () => this.metricErrors = this.metricErrors.filter((item) => item.key !== key);
    switch (key) {
      case 'collections': this.loadMetric(key, error.label, generation, storeId, this.storefrontService.getCollections(storeId), (value) => this.collections = value, onSuccess, onError); break;
      case 'gateways': this.loadMetric(key, error.label, generation, storeId, this.storefrontService.getPaymentGateways(storeId), (value) => this.paymentGateways = value, onSuccess, onError); break;
      case 'products': this.loadMetric(key, error.label, generation, storeId, this.storefrontService.getPublishedProducts(storeId), (value) => this.publishedCount = value.length, onSuccess, onError); break;
      case 'navigation': this.loadMetric(key, error.label, generation, storeId, this.storefrontService.getNavigation(storeId), (value) => this.navigationItems = value, onSuccess, onError); break;
      case 'domains': this.loadMetric(key, error.label, generation, storeId, this.storefrontService.getDomains(storeId), (value) => this.domains = value, onSuccess, onError); break;
      case 'readiness': this.loadMetric(key, error.label, generation, storeId, this.storefrontService.getReadiness(storeId), (value) => this.readiness = value, onSuccess, onError); break;
    }
  }

  private loadMetric<T>(key: StorefrontMetricKey, label: string, generation: number, storeId: string, request: import('rxjs').Observable<T>, apply: (value: T) => void, success?: () => void, failure?: (message: string) => void): void {
    request.subscribe({
      next: (value) => {
        if (generation !== this.metricGeneration || storeId !== this.selectedStorefrontId) return;
        apply(value);
        this.metricErrors = this.metricErrors.filter((item) => item.key !== key);
        success?.();
      },
      error: (err) => {
        if (generation !== this.metricGeneration || storeId !== this.selectedStorefrontId) return;
        const message = err?.error?.detail || 'No se pudo cargar esta sección.';
        if (!this.metricErrors.some((item) => item.key === key)) this.metricErrors = [...this.metricErrors, { key, label, message }];
        failure?.(message);
        this.finishMetricRequest(generation);
      },
      complete: () => this.finishMetricRequest(generation)
    });
  }

  private finishMetricRequest(generation: number): void {
    if (generation !== this.metricGeneration) return;
    this.pendingMetricRequests = Math.max(0, this.pendingMetricRequests - 1);
    if (this.pendingMetricRequests === 0) this.completeLoading();
  }

  private resetStorefrontMetrics(): void {
    this.collections = [];
    this.navigationItems = [];
    this.paymentGateways = [];
    this.publishedCount = 0;
    this.domains = [];
    this.readiness = null;
    this.metricErrors = [];
  }

  private completeLoading(): void {
    this.loading = false;
  }
}

type StorefrontMetricKey = 'collections' | 'gateways' | 'products' | 'navigation' | 'domains' | 'readiness';

type SetupCheck = {
  label: string;
  detail: string;
  done: boolean;
  route: string;
  icon: string;
  requiredPermission: string;
};
