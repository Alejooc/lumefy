import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { vi } from 'vitest';
import { IntegrationService, IntegrationSource, IntegrationSourcePayload, IntegrationSyncRun, IntegrationConnector } from '../../core/services/integration.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { IntegrationListComponent } from './integration-list.component';

describe('IntegrationListComponent connector contract', () => {
  it('selects the installed app connector regardless of supplier response order', () => {
    const suppliers = new Subject<{ id: string; name: string }[]>();
    const connectors = new Subject<Pick<IntegrationConnector, 'provider_key' | 'app_slug'>[]>();
    TestBed.configureTestingModule({ imports: [IntegrationListComponent], providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { data: { appSlug: 'eleganthome' }, queryParamMap: { get: () => 'north' } } } },
      { provide: IntegrationService, useValue: { listSources: () => of([]), listAvailableSuppliers: () => suppliers, listConnectors: () => connectors } },
      { provide: SweetAlertService, useValue: { error: vi.fn() } }
    ] });
    const component = TestBed.createComponent(IntegrationListComponent).componentInstance;
    component.ngOnInit();
    connectors.next([{ provider_key: 'custom_rest', app_slug: null }, { provider_key: 'eleganthome', app_slug: 'eleganthome' }]);
    suppliers.next([{ id: 'north', name: 'Norte' }]);
    expect(component.form.provider_key).toBe('eleganthome');
    expect(component.form.default_supplier_id).toBe('north');
    component.openCreate();
    expect(component.form.provider_key).toBe('eleganthome');
    component.ngOnDestroy();
  });
  it('renders server-provided connector entities, auth and pagination metadata', () => {
    const connector = {
      provider_key: 'custom_rest', name: 'API REST personalizada', version: '1.0', source_type: 'REST',
      auth_types: ['none', 'bearer', 'api_key'], capabilities: ['catalog.read', 'pagination'],
      app_slug: null, configurable_endpoints: true, entities: ['catalog', 'inventory', 'orders'],
      endpoint_templates: { catalog: '/products' }, pagination_modes: ['page', 'cursor'],
      limits: { page_size_max: 500 }, webhook_events: ['catalog.updated'], configuration_schema: {}
    };
    TestBed.configureTestingModule({
      imports: [IntegrationListComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: IntegrationService, useValue: {
          listSources: () => of([]), listAvailableSuppliers: () => of([]), listConnectors: () => of([connector])
        } },
        { provide: SweetAlertService, useValue: { error: vi.fn() } }
      ]
    });
    const fixture = TestBed.createComponent(IntegrationListComponent);
    fixture.componentInstance.showForm = true;
    fixture.detectChanges();

    const details = fixture.nativeElement.querySelector('#integration-provider ~ details');
    expect(details.open).toBe(false);
    details.querySelector('summary').click();
    expect(details.open).toBe(true);
    expect(details.textContent).toContain('Funciones disponibles · catalog.read · pagination');
    expect(details.textContent).toContain('Datos compatibles · catalog · inventory · orders');
    expect(details.textContent).toContain('Autenticación · none · bearer · api_key');
    expect(details.textContent).toContain('Paginación · page · cursor');
  });

  it('keeps the connection draft after a failed test so the merchant can retry', () => {
    TestBed.configureTestingModule({
      imports: [IntegrationListComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: IntegrationService, useValue: {
          listSources: () => of([]), listAvailableSuppliers: () => of([]), listConnectors: () => of([]),
          testDraft: () => throwError(() => ({ status: 502, error: { detail: 'Proveedor temporal no disponible' } }))
        } },
        { provide: SweetAlertService, useValue: { error: vi.fn() } }
      ]
    });
    const fixture = TestBed.createComponent(IntegrationListComponent);
    fixture.componentInstance.form.name = 'REST sintético';
    fixture.componentInstance.form.base_url = 'https://api.example.test';
    fixture.componentInstance.form.products_path = '/v3/items';
    fixture.componentInstance.form.token = 'fictitious-secret';

    fixture.componentInstance.testDraft();

    expect(fixture.componentInstance.draftTestResult?.success).toBe(false);
    expect(fixture.componentInstance.form.name).toBe('REST sintético');
    expect(fixture.componentInstance.form.products_path).toBe('/v3/items');
    expect(fixture.componentInstance.form.token).toBe('fictitious-secret');
  });

  it('shows source and normalized destination examples for a mapping suggestion', () => {
    TestBed.configureTestingModule({
      imports: [IntegrationListComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: IntegrationService, useValue: {
          listSources: () => of([]), listAvailableSuppliers: () => of([]), listConnectors: () => of([])
        } },
        { provide: SweetAlertService, useValue: { error: vi.fn() } }
      ]
    });
    const fixture = TestBed.createComponent(IntegrationListComponent);
    fixture.componentInstance.mappingSourceName = 'REST ficticio';
    fixture.componentInstance.mappingDraft = {
      source_id: 'source-a', success: true, message: 'Campos detectados', request_url: null, sample_count: 1,
      catalog_mode: 'auto', detected_shape: 'simple', mapping: {}, attribute_selection: {}, collections: {},
      suggestions: [{ canonical: 'product.sku', source_path: 'reference', confidence: 100, required: true,
        kind: 'scalar', reason: null, candidates: ['reference'], attribute_keys: [],
        source_example: 'EXT-100', result_example: 'product.sku: EXT-100' }], detected_paths: [], warnings: []
    };
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Origen: EXT-100');
    expect(fixture.nativeElement.textContent).toContain('Resultado de ejemplo: product.sku: EXT-100');
  });

  it('simulates the catalog and confirms only the reviewed fingerprint', () => {
    const plan = {
      counts: { create: 2, update: 1, keep: 3, conflict: 1, invalid: 0, explicit_removal: 0 },
      field_states: {},
      received_count: 7, not_returned_count: null, not_returned_external_ids: [],
      snapshot_complete: false, detached_count: 0,
      conflicts: [{ external_id: '42', reason: 'SKU ya vinculado por otra conexión.', homologation_allowed: true }],
      warnings: ['No se infieren bajas.'], configuration_fingerprint: 'a'.repeat(64)
    };
    const run = { id: 'run-1', source_id: 'source-1', sync_type: 'CATALOG', status: 'QUEUED', details: {} };
    const service = {
      listSources: () => of([]), listAvailableSuppliers: () => of([]), listConnectors: () => of([]),
      simulateCatalogPlan: vi.fn(() => of(plan)),
      syncCatalog: vi.fn(() => of(run))
    };
    const swal = { error: vi.fn(), success: vi.fn() };
    TestBed.configureTestingModule({
      imports: [IntegrationListComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: IntegrationService, useValue: service },
        { provide: SweetAlertService, useValue: swal }
      ]
    });
    const fixture = TestBed.createComponent(IntegrationListComponent);
    const source = { id: 'source-1', name: 'REST ficticio', is_active: true } as IntegrationSource;
    const componentWithPoll = fixture.componentInstance as unknown as {
      pollRun: (syncSource: IntegrationSource, syncRun: IntegrationSyncRun) => void;
    };
    vi.spyOn(componentWithPoll, 'pollRun').mockImplementation(() => undefined);

    fixture.componentInstance.simulateCatalog(source);
    fixture.detectChanges();
    expect(service.simulateCatalogPlan).toHaveBeenCalledWith(source.id);
    expect(fixture.nativeElement.textContent).toContain('Crear 2');
    expect(fixture.nativeElement.textContent).toContain('Conservar 3');
    expect(fixture.nativeElement.textContent).toContain('No se pueden determinar bajas');

    fixture.componentInstance.confirmCatalogPlan();
    expect(service.syncCatalog).toHaveBeenCalledWith(source.id, 'a'.repeat(64));
    expect(fixture.componentInstance.activeRuns['source-1:CATALOG']?.id).toBe('run-1');
  });

  it('lets the merchant explicitly declare a complete catalog snapshot', () => {
    TestBed.configureTestingModule({
      imports: [IntegrationListComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: IntegrationService, useValue: {
          listSources: () => of([]), listAvailableSuppliers: () => of([]), listConnectors: () => of([])
        } },
        { provide: SweetAlertService, useValue: { error: vi.fn() } }
      ]
    });
    const fixture = TestBed.createComponent(IntegrationListComponent);
    fixture.componentInstance.showForm = true;
    fixture.componentInstance.activeFormTab = 'catalog';
    fixture.componentInstance.form.catalog_snapshot_complete = true;
    fixture.detectChanges();

    const builder = fixture.componentInstance as unknown as { buildPayload: () => IntegrationSourcePayload };
    expect(fixture.nativeElement.textContent).toContain('representa todos los productos de esta conexión');
    expect(builder.buildPayload().configuration['catalog_snapshot_complete']).toBe(true);
  });

  it('offers only tenant product candidates and refreshes the plan after explicit homologation', () => {
    const conflict = { external_id: '42', sku: 'SKU-42', reason: 'Vinculado por otra conexión', homologation_allowed: true };
    const plan = {
      counts: { create: 0, update: 0, keep: 0, conflict: 1, invalid: 0, explicit_removal: 0 },
      field_states: {}, received_count: 1, not_returned_count: null, not_returned_external_ids: [],
      snapshot_complete: false, detached_count: 0, conflicts: [conflict], warnings: [],
      configuration_fingerprint: 'b'.repeat(64)
    };
    const candidate = { id: 'local-1', name: 'Producto local', sku: 'SKU-LOCAL' };
    const service = {
      listSources: () => of([]), listAvailableSuppliers: () => of([]), listConnectors: () => of([]),
      simulateCatalogPlan: vi.fn(() => of(plan)),
      searchCatalogHomologationCandidates: vi.fn(() => of([candidate])),
      homologateCatalogProduct: vi.fn(() => of({
        id: 'link-1', external_id: '42', external_sku: 'SKU-42', local_product_id: candidate.id
      }))
    };
    const swal = { error: vi.fn(), success: vi.fn() };
    TestBed.configureTestingModule({
      imports: [IntegrationListComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: IntegrationService, useValue: service },
        { provide: SweetAlertService, useValue: swal }
      ]
    });
    const fixture = TestBed.createComponent(IntegrationListComponent);
    const source = { id: 'source-1', name: 'REST ficticio', is_active: true } as IntegrationSource;

    fixture.componentInstance.simulateCatalog(source);
    fixture.componentInstance.homologationQueries['42'] = 'Producto';
    fixture.componentInstance.searchHomologationCandidate('42');
    fixture.detectChanges();
    expect(service.searchCatalogHomologationCandidates).toHaveBeenCalledWith(source.id, 'Producto');
    expect(fixture.nativeElement.textContent).toContain('Producto local');

    fixture.componentInstance.homologateConflict(conflict, candidate);
    expect(service.homologateCatalogProduct).toHaveBeenCalledWith(source.id, {
      external_id: '42', external_sku: 'SKU-42', local_product_id: 'local-1'
    });
    expect(service.simulateCatalogPlan).toHaveBeenCalledTimes(2);
  });
});
