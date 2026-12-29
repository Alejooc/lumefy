import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { Component, OnDestroy, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { attributeChoices } from './attribute-selection';
import { integrationPreflightLabel } from './preflight-labels';
import { Subscription, map, switchMap, takeWhile, timer } from 'rxjs';
import {
  IntegrationMapping,
  IntegrationConnector,
  IntegrationCatalogPlan,
  IntegrationPreflight,
  IntegrationPreview,
  IntegrationService,
  IntegrationSource,
  IntegrationSourcePayload,
  IntegrationSyncProgress,
  IntegrationSyncRun,
  JsonObject,
  IntegrationTestResult
} from '../../core/services/integration.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { ApiService } from '../../core/services/api.service';
import { PermissionService } from '../../core/services/permission.service';

interface IntegrationForm {
  name: string;
  provider_key: string;
  default_supplier_id: string;
  currency: string;
  price_max_age_minutes: number | null;
  base_url: string;
  auth_type: string;
  token: string;
  api_key_header: string;
  orders_state: number | null;
  orders_city: number | null;
  orders_neighborhood: string;
  orders_payment_method: number;
  orders_mode: string;
  orders_sandbox: boolean;
  orders_idempotency: boolean;
  orders_create_path: string;
  orders_status_path: string;
  products_path: string;
  products_data_path: string;
  asset_base_url: string;
  inventory_path: string;
  inventory_data_path: string;
  inventory_batch_enabled: boolean;
  inventory_batch_query_param: string;
  inventory_batch_size: number;
  pagination_enabled: boolean;
  pagination_type: 'page' | 'cursor';
  page_param: string;
  per_page_param: string;
  per_page: number;
  start_page: number;
  max_pages: number;
  cursor_param: string;
  next_cursor_path: string;
  incremental_enabled: boolean;
  catalog_snapshot_complete: boolean;
  incremental_query_param: string;
  incremental_lookback_minutes: number;
  incremental_format: 'iso8601' | 'date' | 'unix_seconds' | 'unix_milliseconds';
  webhook_enabled: boolean;
  webhook_secret: string;
  webhook_signature_header: string;
  webhook_signature_encoding: 'hex' | 'base64';
  webhook_timestamp_header: string;
  webhook_timestamp_tolerance_seconds: number;
  webhook_event_id_path: string;
  webhook_event_type_path: string;
  webhook_catalog_events: string;
  webhook_default_sync_type: 'CATALOG' | 'INVENTORY' | 'FULL';
}

interface InventoryScheduleDraft {
  mode: 'MANUAL' | 'AUTOMATIC';
  interval_minutes: number;
}

@Component({
  selector: 'app-integration-list',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, CommonModule, FormsModule, PanelHeaderComponent],
  templateUrl: './integration-list.component.html',
  styleUrls: ['./integration-list.component.scss']
})
export class IntegrationListComponent implements OnInit, OnDestroy {
  private route = inject(ActivatedRoute);
  private integrationService = inject(IntegrationService);
  private swal = inject(SweetAlertService);
  private api = inject(ApiService);
  private permissions = inject(PermissionService);
  get canCreateSupplier() { return this.permissions.hasPermission('manage_inventory'); }
  quickSupplierName = '';
  quickSupplierOpen = false;
  quickSupplierBusy = false;
  createQuickSupplier() {
    const name = this.quickSupplierName.trim();
    if (name.length < 2 || this.quickSupplierBusy) return;
    this.quickSupplierBusy = true;
    this.api.post<{ id: string; name: string }>('/suppliers/', { name }).subscribe({
      next: supplier => {
        this.suppliers = [...this.suppliers, supplier];
        this.form.default_supplier_id = supplier.id;
        this.quickSupplierName = ''; this.quickSupplierOpen = false; this.quickSupplierBusy = false;
      },
      error: () => { this.quickSupplierBusy = false; this.swal.error('Error', 'No se pudo crear el proveedor.'); }
    });
  }

  sources: IntegrationSource[] = [];
  sourceSearch = '';
  sourcePage = 0;
  readonly sourcePageSize = 12;
  get filteredSources(): IntegrationSource[] {
    const connector = this.contextAppSlug ? this.connectors.find(c => c.app_slug === this.contextAppSlug) : undefined;
    const term = this.sourceSearch.trim().toLocaleLowerCase();
    return this.sources.filter(s => (!this.contextAppSlug || (!!connector && s.provider_key === connector.provider_key)) &&
      (!term || [s.name, s.provider_key, s.base_url, s.status].join(' ').toLocaleLowerCase().includes(term)));
  }
  get visibleSources(): IntegrationSource[] {
    return this.filteredSources.slice(this.sourcePage * this.sourcePageSize, (this.sourcePage + 1) * this.sourcePageSize);
  }
  get sourcePages(): number { return Math.max(1, Math.ceil(this.filteredSources.length / this.sourcePageSize)); }
  filterSources(): void { this.sourcePage = 0; this.loadVisibleRuns(); }
  changeSourcePage(delta: number): void {
    const next = this.sourcePage + delta;
    if (next < 0 || next >= this.sourcePages) return;
    this.sourcePage = next; this.loadVisibleRuns();
  }
  private loadVisibleRuns(): void {
    for (const source of this.visibleSources) {
      this.scheduleDrafts[source.id] ??= { mode: source.inventory_sync_mode, interval_minutes: source.inventory_sync_interval_minutes || 15 };
      this.loadLatestRun(source);
    }
  }
  connectors: IntegrationConnector[] = [];
  suppliers: Array<{ id: string; name: string }> = [];
  loading = false;
  saving = false;
  testingDraft = false;
  draftTestResult: IntegrationTestResult | null = null;
  showForm = false;
  contextAppSlug = '';
  contextError = '';
  private contextOpened = false;
  activeFormTab: 'connection' | 'catalog' | 'inventory' = 'connection';
  editingId: string | null = null;
  testingId: string | null = null;
  previewingId: string | null = null;
  previewResult: IntegrationPreview | null = null;
  previewSourceName: string | null = null;
  preflightId: string | null = null;
  preflightResult: IntegrationPreflight | null = null;
  preflightSourceName: string | null = null;
  catalogPlanId: string | null = null;
  catalogPlan: IntegrationCatalogPlan | null = null;
  catalogPlanSource: IntegrationSource | null = null;
  confirmingCatalogPlan = false;
  homologationQueries: Record<string, string> = {};
  homologationResults: Record<string, Array<{ id: string; name: string; sku: string | null }>> = {};
  homologationLoadingId: string | null = null;
  homologatingExternalId: string | null = null;
  mappingDraft: IntegrationMapping | null = null;
  mappingSourceName: string | null = null;
  mappingValues: JsonObject = {};
  mappingAttributeSelections: Record<string, Record<string, boolean>> = {};
  mappingSourceId: string | null = null;
  get orderedSuggestions() {
    return [...(this.mappingDraft?.suggestions || [])].sort((a, b) => a.confidence - b.confidence);
  }
  mappingRunningId: string | null = null;
  confirmingMapping = false;
  editingConfiguration: JsonObject = {};
  scheduleDrafts: Record<string, InventoryScheduleDraft> = {};
  scheduleSavingId: string | null = null;
  activeRuns: Record<string, IntegrationSyncRun> = {};
  readonly inventoryIntervals = [5, 15, 30, 60, 180, 360, 720, 1440];
  private readonly polling = new Subscription();
  private readonly pollingRunIds = new Set<string>();
  private requestedSourceHandled = false;
  private simulationGeneration = 0;
  private formBaseline = '';
  private draftTestFingerprint = '';
  dependencyError = '';

  form: IntegrationForm = this.emptyForm();

  get selectedConnector(): IntegrationConnector | undefined {
    return this.connectors.find(connector => connector.provider_key === this.form.provider_key);
  }

  ngOnInit(): void {
    this.loadSources();
    this.contextAppSlug = this.route.snapshot.data?.['appSlug'] || this.route.snapshot.paramMap?.get('slug') || '';
    const requestedSupplierId = this.route.snapshot.queryParamMap.get('default_supplier_id');
    this.loadDependencies(requestedSupplierId);
  }

  loadDependencies(requestedSupplierId?: string | null): void {
    this.dependencyError = '';
    this.contextError = '';
    this.integrationService.listAvailableSuppliers().subscribe({
      next: suppliers => {
        this.suppliers = suppliers;
        if (requestedSupplierId && !this.contextAppSlug && suppliers.some(supplier => supplier.id === requestedSupplierId)) {
          this.openCreate();
          this.form.default_supplier_id = requestedSupplierId;
        } else if (requestedSupplierId && this.contextAppSlug && suppliers.some(supplier => supplier.id === requestedSupplierId)) {
          this.form.default_supplier_id = requestedSupplierId;
        }
      },
      error: () => { this.suppliers = []; this.dependencyError = 'No se pudieron cargar los proveedores.'; }
    });
    this.integrationService.listConnectors().subscribe({
      next: connectors => {
        this.connectors = connectors;
        if (!this.loading) this.loadVisibleRuns();
        if (this.contextAppSlug && !this.contextOpened) {
          const connector = connectors.find(item => item.app_slug === this.contextAppSlug);
        if (!connector) { this.dependencyError = 'Esta app no tiene un conector de proveedor disponible.'; return; }
          const supplier = this.form.default_supplier_id;
          this.openCreate();
          this.form.provider_key = connector.provider_key;
          this.form.default_supplier_id = supplier;
          this.contextOpened = true;
        }
      },
      error: () => { this.connectors = []; this.dependencyError = 'No se pudieron cargar los conectores.'; }
    });
  }

  ngOnDestroy(): void {
    this.polling.unsubscribe();
  }

  emptyForm(): IntegrationForm {
    return {
      name: 'Cuenta principal',
      provider_key: 'custom_rest',
      default_supplier_id: '',
      currency: '',
      price_max_age_minutes: null,
      base_url: '',
      auth_type: 'api_key',
      token: '',
      api_key_header: 'X-API-Key',
      orders_state: null,
      orders_city: null,
      orders_neighborhood: '',
      orders_payment_method: 1,
      orders_mode: 'catalog',
      orders_sandbox: false,
      orders_idempotency: false,
      orders_create_path: '',
      orders_status_path: '',
      products_path: '/products',
      products_data_path: 'data',
      asset_base_url: '',
      inventory_path: '/inventory',
      inventory_data_path: 'data',
      inventory_batch_enabled: true,
      inventory_batch_query_param: 'skus',
      inventory_batch_size: 100,
      pagination_enabled: true,
      pagination_type: 'page',
      page_param: 'page',
      per_page_param: 'per_page',
      per_page: 50,
      start_page: 1,
      max_pages: 1000,
      cursor_param: 'cursor',
      next_cursor_path: 'meta.next_cursor',
      incremental_enabled: false,
      catalog_snapshot_complete: false,
      incremental_query_param: 'updated_since',
      incremental_lookback_minutes: 5,
      incremental_format: 'iso8601',
      webhook_enabled: false,
      webhook_secret: '',
      webhook_signature_header: 'X-Webhook-Signature',
      webhook_signature_encoding: 'hex',
      webhook_timestamp_header: '',
      webhook_timestamp_tolerance_seconds: 300,
      webhook_event_id_path: 'id',
      webhook_event_type_path: 'type',
      webhook_catalog_events: '',
      webhook_default_sync_type: 'INVENTORY'
    };
  }

  loadSources(): void {
    this.loading = true;
    this.integrationService.listSources().subscribe({
      next: (sources) => {
        this.sources = sources;
        const requested = this.route.snapshot.queryParamMap.get('source_id');
        if (requested && !this.requestedSourceHandled) {
          this.requestedSourceHandled = true;
          const source = sources.find(item => item.id === requested);
          if (source) this.openEdit(source);
          else this.contextError = 'La conexión solicitada no está disponible para esta empresa.';
        }
        this.sourcePage = Math.min(this.sourcePage, this.sourcePages - 1);
        this.loadVisibleRuns();
        this.loading = false;
      },
      error: () => {
        this.loading = false;
        this.swal.error('Error', 'No se pudieron cargar las conexiones de esta empresa.');
      }
    });
  }

  openCreate(): void {
    if (this.showForm) return;
    const connector = this.contextAppSlug ? this.connectors.find(item => item.app_slug === this.contextAppSlug) : undefined;
    if (this.contextAppSlug && !connector) {
      this.contextError = 'El conector de esta app todavía no está disponible.';
      return;
    }
    this.editingId = null;
    this.editingConfiguration = {};
    this.draftTestResult = null;
    this.form = this.emptyForm();
    if (connector) this.form.provider_key = connector.provider_key;
    this.activeFormTab = 'connection';
    this.showForm = true;
    this.formBaseline = JSON.stringify(this.form);
  }

  openEdit(source: IntegrationSource): void {
    const config = source.configuration || {};
    const endpoints = this.objectValue(config['endpoints']);
    const products = this.objectValue(endpoints['products']);
    const inventory = this.objectValue(endpoints['inventory']);
    const inventoryBatch = this.objectValue(inventory['batch'] || inventory['sku_batch']);
    const pagination = this.objectValue(products['pagination']);
    const incremental = this.objectValue(products['incremental']);
    const orders = this.objectValue(config['orders']);
    const orderExport = this.objectValue(orders['export']);
    const webhook = this.objectValue(config['webhook']);
    this.editingId = source.id;
    this.editingConfiguration = config;
    this.form = {
      ...this.emptyForm(),
      name: source.name,
      provider_key: source.provider_key || 'custom_rest',
      default_supplier_id: source.default_supplier_id || '',
      currency: this.stringValue(config['currency']).toUpperCase(),
      price_max_age_minutes: this.numberOrNull(config['price_max_age_minutes']),
      base_url: source.base_url,
      auth_type: source.auth_type,
      api_key_header: this.stringValue(config['api_key_header'], 'X-API-Key'),
      orders_state: this.numberOrNull(orderExport['state']),
      orders_city: this.numberOrNull(orderExport['city']),
      orders_neighborhood: this.stringValue(orderExport['neighborhood']),
      orders_payment_method: this.numberValue(orderExport['payment_method'], 1),
      orders_mode: this.stringValue(orders['mode']),
      orders_sandbox: orderExport['sandbox'] === true,
      orders_idempotency: orderExport['idempotency_supported'] === true,
      orders_create_path: this.stringValue(orderExport['create_path']),
      orders_status_path: this.stringValue(orderExport['status_path']),
      products_path: this.stringValue(products['path']),
      products_data_path: this.stringValue(products['data_path']),
      asset_base_url: this.stringValue(config['asset_base_url']),
      inventory_path: this.stringValue(inventory['path']),
      inventory_data_path: this.stringValue(inventory['data_path']),
      inventory_batch_enabled: inventoryBatch['enabled'] === true,
      inventory_batch_query_param: this.stringValue(inventoryBatch['query_param'], 'skus'),
      inventory_batch_size: Number(inventoryBatch['size'] || 100),
      pagination_enabled: pagination['enabled'] === true,
      pagination_type: pagination['type'] === 'cursor' ? 'cursor' : 'page',
      page_param: this.stringValue(pagination['page_param'], 'page'),
      per_page_param: this.stringValue(pagination['per_page_param'], 'per_page'),
      per_page: Number(pagination['per_page'] || 50),
      start_page: Number(pagination['start_page'] || 1),
      max_pages: Number(pagination['max_pages'] || 1000),
      cursor_param: this.stringValue(pagination['cursor_param'], 'cursor'),
      next_cursor_path: this.stringValue(
        pagination['next_cursor_path'] || pagination['next_path'],
        'meta.next_cursor'
      ),
      incremental_enabled: incremental['enabled'] === true,
      catalog_snapshot_complete: config['catalog_snapshot_complete'] === true,
      incremental_query_param: this.stringValue(incremental['query_param'], 'updated_since'),
      incremental_lookback_minutes: Number(incremental['lookback_minutes'] || 5),
      incremental_format: this.incrementalFormatValue(incremental['format']),
      webhook_enabled: webhook['enabled'] === true,
      webhook_secret: '',
      webhook_signature_header: this.stringValue(webhook['signature_header'], 'X-Webhook-Signature'),
      webhook_signature_encoding: webhook['signature_encoding'] === 'base64' ? 'base64' : 'hex',
      webhook_timestamp_header: this.stringValue(webhook['timestamp_header']),
      webhook_timestamp_tolerance_seconds: Number(webhook['timestamp_tolerance_seconds'] || 300),
      webhook_event_id_path: this.stringValue(webhook['event_id_path'], 'id'),
      webhook_event_type_path: this.stringValue(webhook['event_type_path'], 'type'),
      webhook_catalog_events: Object.entries(this.objectValue(webhook['sync_by_event']))
        .filter(([, value]) => value === 'CATALOG')
        .map(([key]) => key)
        .join(', '),
      webhook_default_sync_type: this.webhookSyncTypeValue(webhook['default_sync_type'])
    };
    this.activeFormTab = 'connection';
    this.showForm = true;
    this.formBaseline = JSON.stringify(this.form);
  }

  closeForm(): void {
    this.showForm = false;
    this.editingId = null;
    this.editingConfiguration = {};
    this.draftTestResult = null;
    this.form = this.emptyForm();
    this.formBaseline = '';
    this.draftTestFingerprint = '';
  }

  async requestClose(): Promise<void> {
    if (JSON.stringify(this.form) !== this.formBaseline) {
      const result = await this.swal.confirm('¿Descartar cambios?', 'Los cambios de esta conexión todavía no se han guardado.');
      if (!result.isConfirmed) return;
    }
    this.closeForm();
  }

  private focusField(selector: string): void {
    setTimeout(() => document.querySelector<HTMLElement>(selector)?.focus());
  }

  navigateFormTabs(event: KeyboardEvent): void {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const tabs = Array.from((event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    const current = tabs.indexOf(event.target as HTMLButtonElement);
    if (current < 0) return;
    event.preventDefault();
    const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    tabs[index].click();
    tabs[index].focus();
  }

  selectFormTab(tab: 'connection' | 'catalog' | 'inventory'): void {
    this.activeFormTab = tab;
  }

  save(): void {
    if (!this.form.name.trim() || !this.form.base_url.trim()) {
      this.activeFormTab = 'connection';
      this.focusField(!this.form.name.trim() ? '#integration-name' : '#integration-base-url');
      this.swal.warning('Datos incompletos', 'Completa el nombre y la URL base en la pestaña Conexión.');
      return;
    }
    if (!this.form.products_path.trim()) {
      this.activeFormTab = 'catalog';
      this.focusField('#integration-products-path');
      this.swal.warning('Datos incompletos', 'Completa el endpoint de productos en la pestaña Catálogo.');
      return;
    }
    if (this.form.price_max_age_minutes !== null && (!Number.isInteger(this.form.price_max_age_minutes) ||
        this.form.price_max_age_minutes < 1 || this.form.price_max_age_minutes > 525600)) {
      this.activeFormTab = 'connection';
      this.swal.warning('Vigencia inválida', 'Indica entre 1 y 525600 minutos o deja el campo vacío.');
      return;
    }
    this.saving = true;
    const payload = this.buildPayload();
    const editingId = this.editingId;
    const wasEditing = !!editingId;
    const request = editingId
      ? this.integrationService.updateSource(editingId, payload)
      : this.integrationService.createSource(payload);
    request.subscribe({
      next: () => {
        this.saving = false;
        this.closeForm();
        this.swal.success(wasEditing ? 'Conexión actualizada' : 'Conexión creada');
        this.loadSources();
      },
      error: (error) => {
        this.saving = false;
        this.swal.error('Error', error?.error?.detail || 'No se pudo guardar la conexión.');
      }
    });
  }

  testDraft(): void {
    if (this.testingDraft) return;
    if (!this.form.name.trim() || !this.form.base_url.trim() || !this.form.products_path.trim()) {
      this.draftTestResult = { success: false, status_code: null, message: 'Completa nombre, URL base y endpoint de productos antes de probar.', sample_count: 0 };
      return;
    }
    this.testingDraft = true;
    this.draftTestFingerprint = JSON.stringify(this.form);
    this.draftTestResult = null;
    this.integrationService.testDraft(this.buildPayload()).subscribe({
      next: result => {
        this.draftTestResult = result; this.testingDraft = false;
        if (result.success && this.draftTestFingerprint === JSON.stringify(this.form)) this.activeFormTab = 'catalog';
      },
      error: error => {
        this.draftTestResult = { success: false, status_code: error?.status || null,
          message: error?.error?.detail || 'No se pudo probar. La configuración se conserva para que puedas corregirla y reintentar.', sample_count: 0 };
        this.testingDraft = false;
      }
    });
  }

  private buildPayload(): IntegrationSourcePayload {
    const pagination = {
      enabled: this.form.pagination_enabled,
      type: this.form.pagination_type,
      page_param: this.form.page_param.trim() || 'page',
      per_page_param: this.form.per_page_param.trim() || 'per_page',
      per_page: Math.max(1, Number(this.form.per_page) || 50),
      start_page: Math.max(1, Number(this.form.start_page) || 1),
      max_pages: Math.max(1, Number(this.form.max_pages) || 1000),
      cursor_param: this.form.cursor_param.trim() || 'cursor',
      next_cursor_path: this.form.next_cursor_path.trim() || 'meta.next_cursor'
    };
    const incremental = {
      enabled: this.form.incremental_enabled,
      query_param: this.form.incremental_query_param.trim() || 'updated_since',
      lookback_minutes: Math.min(1440, Math.max(0, Number(this.form.incremental_lookback_minutes) || 5)),
      format: this.form.incremental_format
    };
    const webhook = {
      ...this.objectValue(this.editingConfiguration['webhook']),
      enabled: this.form.webhook_enabled,
      signature_header: this.form.webhook_signature_header.trim() || 'X-Webhook-Signature',
      signature_encoding: this.form.webhook_signature_encoding,
      timestamp_header: this.form.webhook_timestamp_header.trim(),
      timestamp_tolerance_seconds: Math.min(
        86400,
        Math.max(0, Number(this.form.webhook_timestamp_tolerance_seconds) || 300)
      ),
      event_id_path: this.form.webhook_event_id_path.trim() || 'id',
      event_type_path: this.form.webhook_event_type_path.trim() || 'type',
      default_sync_type: this.form.webhook_default_sync_type,
      sync_by_event: {
        ...this.objectValue(this.objectValue(this.editingConfiguration['webhook'])['sync_by_event']),
        ...Object.fromEntries(
          this.form.webhook_catalog_events
            .split(',')
            .map((event) => event.trim())
            .filter(Boolean)
            .map((event) => [event, 'CATALOG'])
        )
      }
    };
    const existingEndpoints = this.objectValue(this.editingConfiguration['endpoints']);
    const existingOrders = this.objectValue(this.editingConfiguration['orders']);
    const existingOrderExport = this.objectValue(existingOrders['export']);
    const existingCollections = this.objectValue(this.editingConfiguration['collections']);
    const existingTransform = this.objectValue(this.editingConfiguration['catalog_transform']);
    const endpoints: JsonObject = {
      products: {
        ...this.objectValue(existingEndpoints['products']),
        path: this.form.products_path.trim(),
        data_path: this.form.products_data_path.trim(),
        pagination,
        incremental
      }
    };
    if (this.form.inventory_path.trim()) {
      endpoints['inventory'] = {
        ...this.objectValue(existingEndpoints['inventory']),
        path: this.form.inventory_path.trim(),
        data_path: this.form.inventory_data_path.trim(),
        batch: {
          enabled: this.form.inventory_batch_enabled,
          query_param: this.form.inventory_batch_query_param.trim() || 'skus',
          size: Math.min(100, Math.max(1, Number(this.form.inventory_batch_size) || 100))
        }
      };
    }
    endpoints['orders'] = {
      ...this.objectValue(existingEndpoints['orders']),
      path: this.stringValue(this.objectValue(existingEndpoints['orders'])['path'], '/api/external/orders'),
      data_path: this.stringValue(this.objectValue(existingEndpoints['orders'])['data_path'], 'data'),
      pagination: {
        enabled: true,
        type: 'page',
        page_param: 'page',
        per_page_param: 'per_page',
        per_page: 20,
        start_page: 1,
        max_pages: 1000,
        last_page_path: 'pagination.pages',
        total_path: 'pagination.total'
      },
      detail_path: this.stringValue(this.objectValue(existingEndpoints['orders'])['detail_path'], '/api/external/orders/{id}'),
      detail_data_path: this.stringValue(this.objectValue(existingEndpoints['orders'])['detail_data_path'], 'data'),
      id_path: this.stringValue(this.objectValue(existingEndpoints['orders'])['id_path'], 'id')
    };
    const credentials: JsonObject = {};
    if (this.form.token.trim()) {
      credentials[this.form.auth_type === 'api_key' ? 'api_key' : 'token'] = this.form.token.trim();
    }
    const existingFieldMap = this.objectValue(this.editingConfiguration['field_map']);
    const fieldMap = Object.keys(existingFieldMap).length ? existingFieldMap : {
      'product.external_id': 'id',
      'product.name': 'product_name',
      'product.sku': 'sku',
      'product.price': 'price',
      'variant.external_id': 'variants[].id',
      'variant.sku': 'variants[].sku',
      'variant.name': 'variants[].name',
      'variant.price': 'variants[].price',
      'variant.stock': 'variants[].stock',
      'variant.attributes': 'variants[].attributes',
      'inventory.external_id': 'sku',
      'inventory.sku': 'sku',
      'inventory.quantity': 'stock'
    };
    const existingOrderMapping = this.objectValue(this.editingConfiguration['order_mapping']);
    if (this.form.webhook_secret.trim()) {
      credentials['webhook_secret'] = this.form.webhook_secret.trim();
    }
    return {
      name: this.form.name.trim(),
      provider_key: this.form.provider_key.trim() || 'custom_rest',
      default_supplier_id: this.form.default_supplier_id || null,
      source_type: 'REST',
      base_url: this.form.base_url.trim(),
      auth_type: this.form.auth_type,
      credentials,
      configuration: {
        ...this.editingConfiguration,
        api_key_header: this.form.api_key_header.trim() || 'X-API-Key',
        asset_base_url: this.form.asset_base_url.trim(),
        currency: this.form.currency.trim().toUpperCase() || null,
        price_max_age_minutes: this.form.price_max_age_minutes,
        catalog_snapshot_complete: this.form.catalog_snapshot_complete,
        endpoints,
        catalog_transform: {
          mode: 'flat_variants',
          parent_path: 'item',
          variant_external_id_path: 'id',
          variant_sku_path: 'sku',
          variant_name_paths: ['color', 'size'],
          variant_attribute_paths: ['color', 'size'],
          ...existingTransform
        },
        collections: {
          ...existingCollections,
          variants_path: 'variants[]'
        },
        orders: {
          ...existingOrders,
          mode: this.form.provider_key === 'eleganthome' ? existingOrders['mode'] : this.form.orders_mode || undefined,
          export: {
            ...existingOrderExport,
            ...(this.form.provider_key === 'eleganthome' ? {} : {
              sandbox: this.form.orders_sandbox,
              idempotency_supported: this.form.orders_idempotency,
              create_path: this.form.orders_create_path.trim() || undefined,
              status_path: this.form.orders_status_path.trim() || undefined
            }),
            state: this.form.orders_state,
            city: this.form.orders_city,
            neighborhood: this.form.orders_neighborhood.trim(),
            payment_method: Number(this.form.orders_payment_method) || 1
          }
        },
        order_mapping: Object.keys(existingOrderMapping).length
          ? existingOrderMapping
          : {
            id: 'id',
            number: 'invoice',
            tracking: 'track',
            status: 'state',
            total: 'total',
            created_at: 'created',
            customer_name: 'client_name',
            items: 'items',
            item_sku: 'sku',
            item_quantity: 'qty',
            item_unit_price: 'unit_price',
            item_total: 'line_total'
          },
        field_map: fieldMap,
        webhook
      }
    };
  }

  test(source: IntegrationSource): void {
    this.testingId = source.id;
    this.integrationService.testSource(source.id).subscribe({
      next: (result) => {
        this.testingId = null;
        if (result.success) {
          this.swal.success('Conexión exitosa', `${result.sample_count} registros detectados.`);
        } else {
          this.swal.error('La conexión falló', result.message);
        }
        this.loadSources();
      },
      error: (error) => {
        this.testingId = null;
        this.swal.error('Error', error?.error?.detail || 'No se pudo probar la conexión.');
      }
    });
  }

  preview(source: IntegrationSource): void {
    this.previewingId = source.id;
    this.previewSourceName = source.name;
    this.previewResult = null;
    this.integrationService.previewSource(source.id).subscribe({
      next: (result) => {
        this.previewingId = null;
        this.previewResult = result;
      },
      error: (error) => {
        this.previewingId = null;
        this.swal.error('Error', error?.error?.detail || 'No se pudo obtener la vista previa.');
      }
    });
  }

  preflight(source: IntegrationSource): void {
    this.preflightId = source.id;
    this.preflightSourceName = source.name;
    this.preflightResult = null;
    this.integrationService.preflightSource(source.id).subscribe({
      next: (result) => {
        this.preflightId = null;
        this.preflightResult = result;
      },
      error: (error) => {
        this.preflightId = null;
        this.swal.error('Error', error?.error?.detail || 'No se pudo validar la compatibilidad de la conexión.');
      }
    });
  }

  simulateCatalog(source: IntegrationSource): void {
    const generation = ++this.simulationGeneration;
    this.catalogPlanId = source.id;
    this.catalogPlan = null;
    this.catalogPlanSource = source;
    this.integrationService.simulateCatalogPlan(source.id).subscribe({
      next: (plan) => {
        if (generation !== this.simulationGeneration) return;
        this.catalogPlanId = null;
        this.catalogPlan = plan;
      },
      error: (error) => {
        if (generation !== this.simulationGeneration) return;
        this.catalogPlanId = null;
        this.swal.error('No se pudo simular', error?.error?.detail || 'No se modificaron datos del catálogo.');
      }
    });
  }

  confirmCatalogPlan(): void {
    const source = this.catalogPlanSource;
    const plan = this.catalogPlan;
    if (!source || !plan || this.confirmingCatalogPlan) return;
    this.confirmingCatalogPlan = true;
    this.integrationService.syncCatalog(source.id, plan.configuration_fingerprint).subscribe({
      next: (run) => {
        this.confirmingCatalogPlan = false;
        this.activeRuns[this.runKey(source.id, 'CATALOG')] = run;
        this.swal.success('Sincronización en cola', 'Se encoló la versión de configuración que acabas de revisar.');
        this.pollRun(source, run);
      },
      error: (error) => {
        this.confirmingCatalogPlan = false;
        if (error.status === 409) this.catalogPlan = null;
        this.swal.error('La simulación caducó', error?.error?.detail || 'Vuelve a simular antes de sincronizar.');
      }
    });
  }

  searchHomologationCandidate(externalId: string): void {
    const source = this.catalogPlanSource;
    const query = this.homologationQueries[externalId]?.trim() || '';
    if (!source || query.length < 2) return;
    this.homologationLoadingId = externalId;
    this.integrationService.searchCatalogHomologationCandidates(source.id, query).subscribe({
      next: (items) => {
        this.homologationLoadingId = null;
        this.homologationResults[externalId] = items;
      },
      error: (error) => {
        this.homologationLoadingId = null;
        this.swal.error('Error', error?.error?.detail || 'No se encontraron productos locales.');
      }
    });
  }

  homologateConflict(
    conflict: { external_id: string; sku?: string },
    product: { id: string; name: string; sku: string | null }
  ): void {
    const source = this.catalogPlanSource;
    if (!source) return;
    this.homologatingExternalId = conflict.external_id;
    this.integrationService.homologateCatalogProduct(source.id, {
      external_id: conflict.external_id,
      external_sku: conflict.sku || null,
      local_product_id: product.id
    }).subscribe({
      next: () => {
        this.homologatingExternalId = null;
        this.swal.success('Producto homologado', 'La relación quedó guardada en esta conexión.');
        this.simulateCatalog(source);
      },
      error: (error) => {
        this.homologatingExternalId = null;
        this.swal.error('No se pudo homologar', error?.error?.detail || 'Revisa el producto y vuelve a intentarlo.');
      }
    });
  }

  preflightCheckLabel(code: string): string {
    return integrationPreflightLabel(code);
  }

  detectMapping(source: IntegrationSource): void {
    this.mappingRunningId = source.id;
    this.mappingSourceId = source.id;
    this.mappingSourceName = source.name;
    this.mappingDraft = null;
    this.integrationService.suggestMapping(source.id).subscribe({
      next: (result) => {
        this.mappingRunningId = null;
        this.mappingDraft = result;
        this.mappingValues = { ...result.mapping };
        this.mappingAttributeSelections = Object.fromEntries(
          result.suggestions
            .filter((suggestion) => suggestion.kind === 'attributes' && suggestion.attribute_keys.length)
            .map((suggestion) => {
              const savedSelection = result.attribute_selection?.[suggestion.canonical];
              return [suggestion.canonical, attributeChoices(suggestion.attribute_keys, savedSelection)];
            })
        );
      },
      error: (error) => {
        this.mappingRunningId = null;
        this.swal.error('Error', error?.error?.detail || 'No se pudo detectar el mapeo automáticamente.');
      }
    });
  }

  confirmMapping(): void {
    if (!this.mappingDraft || !this.mappingSourceId) return;
    this.confirmingMapping = true;
    const mapping = Object.fromEntries(
      Object.entries(this.mappingValues).filter(([, value]) => value !== null && value !== undefined && String(value).trim() !== '')
    );
    const attributeKeys: Record<string, string[]> = {};
    const attributeSelection: Record<string, string[]> = {};
    for (const suggestion of this.mappingDraft.suggestions) {
      if (suggestion.kind !== 'attributes' || !suggestion.attribute_keys.length) continue;
      attributeKeys[suggestion.canonical] = suggestion.attribute_keys;
      attributeSelection[suggestion.canonical] = suggestion.attribute_keys.filter(
        (key) => this.mappingAttributeSelections[suggestion.canonical]?.[key] !== false
      );
    }
    this.integrationService.confirmMapping(this.mappingSourceId, {
      mapping,
      catalog_mode: this.mappingDraft.catalog_mode,
      collections: this.mappingDraft.collections,
      attribute_keys: attributeKeys,
      attribute_selection: attributeSelection
    }).subscribe({
      next: (updated) => {
        this.confirmingMapping = false;
        this.sources = this.sources.map((source) => source.id === updated.id ? updated : source);
        this.mappingDraft = null;
        this.swal.success('Mapeo confirmado', 'La sincronización utilizará esta homologación.');
      },
      error: (error) => {
        this.confirmingMapping = false;
        this.swal.error('Error', error?.error?.detail || 'No se pudo guardar el mapeo.');
      }
    });
  }

  closeMapping(): void {
    this.mappingDraft = null;
    this.mappingSourceId = null;
    this.mappingSourceName = null;
    this.mappingValues = {};
    this.mappingAttributeSelections = {};
  }

  canonicalLabel(canonical: string): string {
    const labels: Record<string, string> = {
      'product.external_id': 'ID externo del producto',
      'product.name': 'Nombre del producto',
      'product.description': 'Descripción',
      'product.sku': 'SKU del producto',
      'product.internal_reference': 'Referencia interna',
      'product.barcode': 'Código de barras',
      'product.price': 'Precio del producto',
      'product.cost': 'Costo del producto',
      'product.category.external_id': 'ID externo de categoría',
      'product.category.name': 'Nombre de categoría',
      'product.brand.external_id': 'ID externo de marca',
      'product.brand.name': 'Marca',
      'product.supplier.external_id': 'ID externo de proveedor',
      'product.supplier.name': 'Nombre de proveedor',
      'product.weight': 'Peso (kg)',
      'product.volume': 'Volumen (L)',
      'product.tax_rate': 'Impuesto (%)',
      'product.min_stock': 'Stock mínimo',
      'product.product_type': 'Tipo de producto',
      'product.track_inventory': 'Controla inventario',
      'product.tracking_type': 'Tipo de seguimiento',
      'product.sale_ok': 'Se puede vender',
      'product.purchase_ok': 'Se puede comprar',
      'product.unit.name': 'Unidad de medida',
      'product.purchase_unit.name': 'Unidad de compra',
      'product.images': 'Imágenes',
      'variant.external_id': 'ID externo de variante',
      'variant.sku': 'SKU de variante',
      'variant.name': 'Nombre de variante',
      'variant.barcode': 'Código de barras de variante',
      'variant.price': 'Precio de variante',
      'variant.cost': 'Costo de variante',
      'variant.stock': 'Inventario de variante',
      'variant.stock_temp': 'Inventario temporal',
      'variant.attributes': 'Atributos de variante'
    };
    if (canonical.startsWith('product.attributes.')) {
      return `Atributo: ${canonical.replace('product.attributes.', '')}`;
    }
    return labels[canonical] || canonical;
  }

  mappingConfidenceClass(confidence: number): string {
    if (confidence >= 90) return 'text-success';
    if (confidence >= 70) return 'text-warning';
    return 'text-danger';
  }

  mappingStatus(source: IntegrationSource): string {
    return source.configuration?.['mapping_status'] === 'confirmed' ? 'Mapeo confirmado' : 'Mapeo pendiente';
  }

  saveInventorySchedule(source: IntegrationSource): void {
    const draft = this.scheduleDrafts[source.id];
    if (!draft) return;
    this.scheduleSavingId = source.id;
    this.integrationService.updateInventorySchedule(source.id, {
      mode: draft.mode,
      interval_minutes: draft.mode === 'AUTOMATIC' ? Number(draft.interval_minutes) : null
    }).subscribe({
      next: (updated) => {
        this.scheduleSavingId = null;
        this.sources = this.sources.map((item) => item.id === updated.id ? updated : item);
        this.swal.success(
          'Programación guardada',
          draft.mode === 'AUTOMATIC' ? 'El inventario se ejecutará automáticamente.' : 'El inventario quedó en modo manual.'
        );
      },
      error: (error) => {
        this.scheduleSavingId = null;
        this.swal.error('Error', error?.error?.detail || 'No se pudo guardar la programación.');
      }
    });
  }

  syncCatalog(source: IntegrationSource): void {
    this.simulateCatalog(source);
  }

  syncInventory(source: IntegrationSource): void {
    this.queueSync(source, 'INVENTORY');
  }

  syncOrders(source: IntegrationSource): void {
    this.queueSync(source, 'ORDERS');
  }

  reviewOrders(source: IntegrationSource): void {
    this.integrationService.listExternalOrders(source.id).subscribe({
      next: async orders => {
        const pending = orders.filter(order => order.direction === 'INBOUND' && order.status === 'PENDING_MAPPING');
        if (!pending.length) {
          this.swal.input({ title: 'Órdenes', text: 'No hay órdenes pendientes en los últimos registros.' });
          return;
        }
        const choice = await this.swal.input({ title: 'Órdenes pendientes', input: 'select',
          inputOptions: Object.fromEntries(pending.map(order => [order.id, `${order.external_number || order.external_order_id} · ${order.error_message || 'Pendiente'}`])),
          text: 'Homologa primero los productos en esta conexión. Reintentar consulta el detalle actualizado al proveedor.',
          showCancelButton: true, confirmButtonText: 'Reintentar', cancelButtonText: 'Cancelar' });
        if (!choice.isConfirmed || !choice.value) return;
        this.integrationService.retryExternalOrder(source.id, String(choice.value)).subscribe({
          next: () => this.swal.success('Orden importada'),
          error: error => this.swal.error('No se pudo importar', error?.error?.detail || 'Revisa la homologación.'),
        });
      },
      error: error => this.swal.error('Error', error?.error?.detail || 'No se pudieron consultar las órdenes.'),
    });
  }

  isSyncActive(source: IntegrationSource, syncType: 'CATALOG' | 'INVENTORY' | 'ORDERS'): boolean {
    const status = this.activeRuns[this.runKey(source.id, syncType)]?.status;
    return status === 'QUEUED' || status === 'RUNNING';
  }

  syncStatus(source: IntegrationSource, syncType: 'CATALOG' | 'INVENTORY' | 'ORDERS'): string | null {
    const run = this.activeRuns[this.runKey(source.id, syncType)];
    if (!run) return null;
    const labels: Record<string, string> = {
      QUEUED: 'En cola',
      RUNNING: 'Ejecutando',
      SUCCESS: 'Completada',
      PARTIAL: 'Completada con alertas',
      FAILED: 'Falló'
    };
    return labels[run.status] || run.status;
  }

  syncProgress(source: IntegrationSource, syncType: 'CATALOG' | 'INVENTORY' | 'ORDERS'): IntegrationSyncProgress | null {
    const run = this.activeRuns[this.runKey(source.id, syncType)];
    const raw = run?.details?.['progress'];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const progress = raw as JsonObject;
    return {
      stage: this.stringValue(progress['stage'], 'PROCESSING'),
      message: this.stringValue(progress['message'], 'Procesando sincronización...'),
      percent: this.numberValue(progress['percent'], run?.status === 'SUCCESS' ? 100 : 0),
      current: this.numberValue(progress['current'], 0),
      total: this.numberOrNull(progress['total']),
      entity: this.stringOrNull(progress['entity']),
      page: this.numberOrNull(progress['page']),
      pages_total: this.numberOrNull(progress['pages_total']),
      items_received: this.numberOrNull(progress['items_received']),
      items_total: this.numberOrNull(progress['items_total']),
      items_failed: this.numberOrNull(progress['items_failed']),
      created: this.numberOrNull(progress['created']),
      updated: this.numberOrNull(progress['updated'])
    };
  }

  intervalLabel(minutes: number | null): string {
    if (!minutes) return 'Manual';
    if (minutes < 60) return `Cada ${minutes} min`;
    if (minutes === 60) return 'Cada hora';
    if (minutes < 1440) return `Cada ${minutes / 60} h`;
    return 'Cada día';
  }

  private queueSync(source: IntegrationSource, syncType: 'INVENTORY' | 'ORDERS'): void {
    const request = syncType === 'INVENTORY'
      ? this.integrationService.syncInventory(source.id)
      : this.integrationService.syncOrders(source.id);
    request.subscribe({
      next: (run) => {
        this.activeRuns[this.runKey(source.id, syncType)] = run;
        this.swal.success('Sincronización en cola', 'Puedes seguir trabajando mientras Lumefy procesa los datos.');
        this.pollRun(source, run);
      },
      error: (error) => {
        this.swal.error('Error', error?.error?.detail || 'No se pudo poner la sincronización en cola.');
      }
    });
  }

  private pollRun(source: IntegrationSource, queuedRun: IntegrationSyncRun): void {
    if (this.pollingRunIds.has(queuedRun.id)) return;
    this.pollingRunIds.add(queuedRun.id);
    const key = this.runKey(source.id, queuedRun.sync_type === 'FULL' ? 'CATALOG' : queuedRun.sync_type);
    const terminalStatuses = new Set(['SUCCESS', 'PARTIAL', 'FAILED']);
    const subscription = timer(1000, 2000).pipe(
      switchMap(() => this.integrationService.listRuns(source.id)),
      map((runs) => runs.find((run) => run.id === queuedRun.id) || queuedRun),
      takeWhile((run) => !terminalStatuses.has(run.status), true)
    ).subscribe({
      next: (run) => {
        this.activeRuns[key] = run;
        if (!terminalStatuses.has(run.status)) return;
        this.loadSources();
        if (run.status === 'FAILED') {
        this.swal.error('Sincronización fallida', run.error_message || 'Revisa la configuración de la conexión.');
        } else if (run.status === 'PARTIAL') {
          this.swal.warning('Sincronización parcial', `${run.items_failed} registros no pudieron procesarse.`);
        } else if (run.sync_type === 'CATALOG') {
          this.swal.success('Catálogo actualizado', `${run.products_created} creados y ${run.products_updated} actualizados.`);
        } else if (run.sync_type === 'ORDERS') {
          const details = this.objectValue(run.details);
          this.swal.success(
            'Órdenes importadas',
            `${this.numberValue(details['orders_created'], 0)} creadas · ${this.numberValue(details['orders_pending_mapping'], 0)} pendientes de homologación.`
          );
        } else {
          this.swal.success('Inventario actualizado', `${run.inventory_updated} existencias actualizadas.`);
        }
      },
      error: () => {
        this.pollingRunIds.delete(queuedRun.id);
        delete this.activeRuns[key];
        this.swal.error('Seguimiento interrumpido', 'Actualiza la página para consultar el resultado.');
      },
      complete: () => {
        this.pollingRunIds.delete(queuedRun.id);
      }
    });
    this.polling.add(subscription);
  }

  private runKey(sourceId: string, syncType: 'CATALOG' | 'INVENTORY' | 'ORDERS'): string {
    return `${sourceId}:${syncType}`;
  }

  private loadLatestRun(source: IntegrationSource): void {
    this.integrationService.listRuns(source.id).subscribe({
      next: (runs) => {
        const latestByKey = new Map<string, IntegrationSyncRun>();
        for (const run of runs) {
          const key = this.runKey(source.id, run.sync_type === 'FULL' ? 'CATALOG' : run.sync_type);
          if (!latestByKey.has(key)) latestByKey.set(key, run);
        }
        for (const [key, run] of latestByKey) {
          this.activeRuns[key] = run;
          if (run.status === 'QUEUED' || run.status === 'RUNNING') {
            this.pollRun(source, run);
          }
        }
      }
    });
  }

  private objectValue(value: unknown): JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : {};
  }

  private stringValue(value: unknown, fallback = ''): string {
    return typeof value === 'string' ? value : fallback;
  }

  private incrementalFormatValue(value: unknown): IntegrationForm['incremental_format'] {
    if (value === 'date') return 'date';
    if (value === 'unix_seconds') return 'unix_seconds';
    if (value === 'unix_milliseconds') return 'unix_milliseconds';
    return 'iso8601';
  }

  private webhookSyncTypeValue(value: unknown): IntegrationForm['webhook_default_sync_type'] {
    if (value === 'CATALOG' || value === 'FULL') return value;
    return 'INVENTORY';
  }

  private stringOrNull(value: unknown): string | null {
    return typeof value === 'string' ? value : null;
  }

  private numberValue(value: unknown, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  }

  private numberOrNull(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
  }

  enable(source: IntegrationSource): void {
    this.integrationService.updateSource(source.id, { is_active: true }).subscribe({
      next: (updated) => {
        this.sources = this.sources.map((item) => item.id === updated.id ? updated : item);
        this.swal.success('Conexión activada', 'Ya puedes ejecutar el catálogo y el inventario.');
      },
      error: (error) => this.swal.error('Error', error?.error?.detail || 'No se pudo activar la conexión.')
    });
  }

  async disable(source: IntegrationSource): Promise<void> {
    const result = await this.swal.confirm('Desactivar conexión', `¿Desactivar ${source.name}?`);
    if (!result.isConfirmed) return;
    this.integrationService.disableSource(source.id).subscribe({
      next: () => {
        this.swal.success('Conexión desactivada');
        this.loadSources();
      },
      error: () => this.swal.error('Error', 'No se pudo desactivar la conexión.')
    });
  }

  statusLabel(status: string): string {
    const labels: Record<string, string> = {
      DRAFT: 'Borrador',
      CONNECTED: 'Conectado',
      ERROR: 'Error',
      DISABLED: 'Desactivado'
    };
    return labels[status] || status;
  }
}
