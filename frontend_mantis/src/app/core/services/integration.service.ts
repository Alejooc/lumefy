import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[];
export interface JsonObject {
  [key: string]: JsonValue;
}

export interface IntegrationSource {
  id: string;
  company_id: string | null;
  app_install_id: string | null;
  default_supplier_id?: string | null;
  name: string;
  provider_key: string;
  source_type: string;
  base_url: string;
  auth_type: string;
  credentials_configured: boolean;
  configuration: JsonObject;
  status: string;
  is_active: boolean;
  last_tested_at: string | null;
  last_synced_at: string | null;
  last_catalog_synced_at: string | null;
  last_inventory_synced_at: string | null;
  last_sync_status: string | null;
  last_error: string | null;
  inventory_sync_mode: 'MANUAL' | 'AUTOMATIC';
  inventory_sync_interval_minutes: number | null;
  next_inventory_sync_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IntegrationSourcePayload {
  name: string;
  provider_key: string;
  source_type: string;
  base_url: string;
  auth_type: string;
  credentials: JsonObject;
  configuration: JsonObject;
  default_supplier_id?: string | null;
}

export interface IntegrationConnector {
  provider_key: string;
  name: string;
  version: string;
  source_type: string;
  auth_types: string[];
  capabilities: string[];
  app_slug: string | null;
  configurable_endpoints: boolean;
  entities: string[];
  endpoint_templates: Record<string, string> | null;
  pagination_modes: string[];
  limits: Record<string, number> | null;
  webhook_events: string[];
  configuration_schema: Record<string, { type: string; default?: string; values?: string[] }> | null;
}

export interface IntegrationTestResult {
  success: boolean;
  status_code: number | null;
  message: string;
  sample_count: number;
}

export interface IntegrationPreviewEntity {
  available: boolean;
  request_url: string | null;
  status_code: number | null;
  pagination_enabled: boolean;
  pagination_type: string | null;
  page: number | null;
  page_size: number | null;
  received_count: number;
  mapped: JsonObject[];
  raw: JsonObject[];
  error: string | null;
  variants_count: number;
  images_count: number;
  attributes_count: number;
}

export interface IntegrationPreview {
  success: boolean;
  source_id: string;
  message: string;
  products: IntegrationPreviewEntity;
  inventory: IntegrationPreviewEntity | null;
  errors: string[];
}

export interface IntegrationPreflightCheck {
  code: string;
  ok: boolean;
  severity: string;
  message: string;
  sample_count?: number;
  linked_count?: number;
  warehouse_configured?: boolean;
}

export interface IntegrationPreflight {
  source_id: string;
  success: boolean;
  message: string;
  checks: IntegrationPreflightCheck[];
  warnings: string[];
  errors: string[];
  catalog: { endpoint_configured: boolean; sample_count: number; mapped_count: number; linked_count: number; conflict_count: number };
  inventory: { endpoint_configured: boolean; batch_enabled: boolean; sample_count: number; mapped_count: number };
}

export interface IntegrationCatalogPlan {
  counts: { create: number; update: number; keep: number; conflict: number; invalid: number; explicit_removal: number };
  field_states: Record<string, { value: number; absent: number; null: number; empty: number; omitted: number; excluded: number }>;
  received_count: number;
  not_returned_count: number | null;
  not_returned_external_ids: string[];
  snapshot_complete: boolean;
  detached_count: number;
  conflicts: Array<{ external_id: string; sku?: string | null; reason: string; homologation_allowed: boolean }>;
  warnings: string[];
  configuration_fingerprint: string;
}

export interface IntegrationMappingSuggestion {
  canonical: string;
  source_path: string | null;
  confidence: number;
  required: boolean;
  kind: string;
  reason: string | null;
  candidates: string[];
  attribute_keys: string[];
  source_example?: string | null;
  result_example?: string | null;
}

export interface IntegrationMapping {
  source_id: string;
  success: boolean;
  message: string;
  request_url: string | null;
  sample_count: number;
  catalog_mode: string;
  detected_shape: string;
  mapping: JsonObject;
  attribute_selection: Record<string, string[]>;
  collections: JsonObject;
  suggestions: IntegrationMappingSuggestion[];
  detected_paths: string[];
  warnings: string[];
}

export interface IntegrationSyncRun {
  id: string;
  source_id: string;
  sync_type: 'CATALOG' | 'INVENTORY' | 'ORDERS' | 'FULL';
  trigger_type: 'MANUAL' | 'SCHEDULED' | 'WEBHOOK';
  status: string;
  queued_at: string;
  started_at: string | null;
  finished_at: string | null;
  products_processed: number;
  products_created: number;
  products_updated: number;
  inventory_processed: number;
  inventory_updated: number;
  items_failed: number;
  details: JsonObject;
  error_message: string | null;
  created_at: string;
}

export interface IntegrationOrderLink {
  id: string;
  source_id: string;
  sale_id: string | null;
  external_order_id: string;
  external_number: string | null;
  direction: 'INBOUND' | 'OUTBOUND';
  status: string;
  provider_status: string | null;
  error_message: string | null;
  imported_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface IntegrationSyncProgress {
  stage: string;
  message: string;
  percent: number;
  current: number;
  total: number | null;
  entity: string | null;
  page: number | null;
  pages_total: number | null;
  items_received: number | null;
  items_total: number | null;
  items_failed: number | null;
  created: number | null;
  updated: number | null;
}

@Injectable({ providedIn: 'root' })
export class IntegrationService {
  private api = inject(ApiService);

  listSources(): Observable<IntegrationSource[]> {
    return this.api.get<IntegrationSource[]>('/integrations/sources');
  }

  listConnectors(): Observable<IntegrationConnector[]> {
    return this.api.get<IntegrationConnector[]>('/integrations/connectors');
  }

  listAvailableSuppliers(): Observable<Array<{ id: string; name: string }>> {
    return this.api.get<Array<{ id: string; name: string }>>('/integrations/available-suppliers');
  }

  createSource(payload: IntegrationSourcePayload): Observable<IntegrationSource> {
    return this.api.post<IntegrationSource>('/integrations/sources', payload);
  }

  testDraft(payload: IntegrationSourcePayload): Observable<IntegrationTestResult> {
    return this.api.post<IntegrationTestResult>('/integrations/test-draft', payload);
  }

  updateSource(id: string, payload: Partial<IntegrationSourcePayload> & { is_active?: boolean }): Observable<IntegrationSource> {
    return this.api.put<IntegrationSource>(`/integrations/sources/${id}`, payload);
  }

  disableSource(id: string): Observable<{ ok: boolean }> {
    return this.api.delete<{ ok: boolean }>(`/integrations/sources/${id}`);
  }

  testSource(id: string): Observable<IntegrationTestResult> {
    return this.api.post<IntegrationTestResult>(`/integrations/sources/${id}/test`, {});
  }

  previewSource(id: string): Observable<IntegrationPreview> {
    return this.api.post<IntegrationPreview>(`/integrations/sources/${id}/preview`, {});
  }

  preflightSource(id: string): Observable<IntegrationPreflight> {
    return this.api.post<IntegrationPreflight>(`/integrations/sources/${id}/preflight`, {});
  }

  simulateCatalogPlan(id: string): Observable<IntegrationCatalogPlan> {
    return this.api.post<IntegrationCatalogPlan>(`/integrations/sources/${id}/catalog-plan`, {}, undefined, true);
  }

  confirmCatalogPlan(id: string, configurationFingerprint: string): Observable<IntegrationSyncRun> {
    return this.api.post<IntegrationSyncRun>(`/integrations/sources/${id}/catalog-plan/confirm`, {
      configuration_fingerprint: configurationFingerprint
    }, undefined, true);
  }

  searchCatalogHomologationCandidates(
    id: string,
    query: string
  ): Observable<Array<{ id: string; name: string; sku: string | null }>> {
    return this.api.get<Array<{ id: string; name: string; sku: string | null }>>(
      '/integrations/sources/' + id + '/catalog-homologation-candidates?q=' + encodeURIComponent(query)
    );
  }

  homologateCatalogProduct(
    id: string,
    payload: { external_id: string; external_sku: string | null; local_product_id: string }
  ): Observable<{ id: string; external_id: string; external_sku: string | null; local_product_id: string }> {
    return this.api.post(
      '/integrations/sources/' + id + '/catalog-homologations',
      payload
    );
  }

  suggestMapping(id: string): Observable<IntegrationMapping> {
    return this.api.post<IntegrationMapping>(`/integrations/sources/${id}/mapping-suggestion`, {});
  }

  confirmMapping(id: string, payload: {
    mapping: JsonObject;
    catalog_mode: string;
    collections: JsonObject;
    attribute_keys: Record<string, string[]>;
    attribute_selection: Record<string, string[]>;
  }): Observable<IntegrationSource> {
    return this.api.post<IntegrationSource>(`/integrations/sources/${id}/mapping-confirm`, payload);
  }

  updateInventorySchedule(
    id: string,
    payload: { mode: 'MANUAL' | 'AUTOMATIC'; interval_minutes: number | null }
  ): Observable<IntegrationSource> {
    return this.api.put<IntegrationSource>(`/integrations/sources/${id}/inventory-schedule`, payload);
  }

  syncCatalog(id: string, configurationFingerprint: string): Observable<IntegrationSyncRun> {
    return this.confirmCatalogPlan(id, configurationFingerprint);
  }

  syncInventory(id: string): Observable<IntegrationSyncRun> {
    return this.api.post<IntegrationSyncRun>(`/integrations/sources/${id}/sync/inventory`, {});
  }

  syncOrders(id: string): Observable<IntegrationSyncRun> {
    return this.api.post<IntegrationSyncRun>(`/integrations/sources/${id}/sync/orders`, {});
  }

  listRuns(id: string): Observable<IntegrationSyncRun[]> {
    return this.api.get<IntegrationSyncRun[]>(`/integrations/sources/${id}/runs`);
  }

  listExternalOrders(id: string): Observable<IntegrationOrderLink[]> {
    return this.api.get<IntegrationOrderLink[]>(`/integrations/sources/${id}/orders`);
  }

  retryExternalOrder(sourceId: string, orderId: string): Observable<IntegrationOrderLink> {
    return this.api.post<IntegrationOrderLink>(`/integrations/sources/${sourceId}/orders/${orderId}/retry`, {});
  }

  exportSale(id: string, saleId: string): Observable<IntegrationOrderLink> {
    return this.api.post<IntegrationOrderLink>(`/integrations/sources/${id}/orders/export/${saleId}`, {});
  }

  supplierOrderPlan(saleId: string) {
    return this.api.get<{ groups: { source_id: string; supplier_id: string; lines: { sku: string; quantity: number }[];
      order?: { id: string; status: string; provider_status: string | null; packages: { id: string; tracking: string }[] } }[];
      pending: { item_id: string; reason: string }[] }>(`/integrations/sales/${saleId}/supplier-order-plan`);
  }

  refreshSupplierOrder(sourceId: string, orderId: string) {
    return this.api.post<{ provider_status: string; packages: { id: string; tracking: string }[] }>(
      `/integrations/sources/${sourceId}/orders/${orderId}/refresh`, {});
  }
}
