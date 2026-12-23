import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { EcommerceContextService } from '../../../core/services/ecommerce-context.service';
import { PermissionService } from '../../../core/services/permission.service';
import { StorefrontAdminService, StorefrontOperationException } from '../../../core/services/storefront-admin.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { EcommerceOverviewComponent } from './ecommerce-overview.component';

describe('EcommerceOverviewComponent partial metrics', () => {
  it('does not imply an enabled store is ready for visits before its domain is verified', async () => {
    await TestBed.configureTestingModule({
      imports: [EcommerceOverviewComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: {} },
        { provide: EcommerceContextService, useValue: {} },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: SweetAlertService, useValue: {} }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceOverviewComponent());
    component.storefronts = [{ id: 'store-1', name: 'Tienda', subdomain: '', is_enabled: true } as never];
    component.selectedStorefrontId = 'store-1';
    expect(component.setupChecks[0].detail).toBe('Habilitada; configura o verifica el dominio');

    component.domains = [{ id: 'domain-1', is_verified: true } as never];
    expect(component.setupChecks[0].detail).toBe('Dominio verificado; lista para recibir visitas');
  });

  it('maps readiness blockers to the responsible module and checks its permission', async () => {
    const permissions = { hasPermission: vi.fn<(permission: string) => boolean>().mockReturnValue(false) };
    await TestBed.configureTestingModule({
      imports: [EcommerceOverviewComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: {} },
        { provide: EcommerceContextService, useValue: {} },
        { provide: PermissionService, useValue: permissions },
        { provide: SweetAlertService, useValue: {} }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceOverviewComponent());
    component.readiness = {
      ready: false, sandbox_ready: false, published_products: 0, out_of_stock_products: 2,
      enabled_payment_gateways: 0, sandbox_payment_gateways: 0, production_payment_gateways: 0,
      primary_custom_domain: 'tienda.ejemplo.com', primary_custom_domain_status: 'pending_verification',
      issues: ['2 producto(s) publicado(s) no tienen stock.', 'Verifica el dominio personalizado principal.']
    };

    expect(component.readinessIssueActions.map(({ route, permission }) => ({ route, permission }))).toEqual([
      { route: '/inventory', permission: 'manage_inventory' },
      { route: '/apps/ecommerce/store', permission: 'manage_storefront' }
    ]);
    expect(component.canResolveReadinessIssue(component.readinessIssueActions[0])).toBe(false);
    expect(permissions.hasPermission).toHaveBeenCalledWith('manage_inventory');
  });

  it('does not offer or execute exception resolution without storefront management', async () => {
    const permissions = { hasPermission: vi.fn<(permission: string) => boolean>().mockReturnValue(false) };
    const service = { getStorefronts: vi.fn().mockReturnValue(of([])), resolveLatePaymentAlert: vi.fn() };
    const swal = { input: vi.fn(), error: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [EcommerceOverviewComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: service },
        { provide: EcommerceContextService, useValue: { resolveSelectedStorefront: () => '' } },
        { provide: PermissionService, useValue: permissions },
        { provide: SweetAlertService, useValue: swal }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceOverviewComponent());
    const exception = { audit_event_id: 'audit-1', manual_resolution_required: true } as StorefrontOperationException;
    expect(component.canResolveStorefrontExceptions).toBe(false);
    await component.resolveLatePaymentAlert(exception);

    expect(permissions.hasPermission).toHaveBeenCalledWith('manage_storefront');
    expect(swal.input).not.toHaveBeenCalled();
    expect(service.resolveLatePaymentAlert).not.toHaveBeenCalled();
  });

  it('only offers the order destination when the user can view sales', async () => {
    const permissions = { hasPermission: vi.fn<(permission: string) => boolean>() };
    const service = { getStorefronts: vi.fn().mockReturnValue(of([])) };
    await TestBed.configureTestingModule({
      imports: [EcommerceOverviewComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: service },
        { provide: EcommerceContextService, useValue: { resolveSelectedStorefront: () => '' } },
        { provide: PermissionService, useValue: permissions },
        { provide: SweetAlertService, useValue: { error: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceOverviewComponent());
    permissions.hasPermission.mockReturnValue(false);
    expect(component.canViewSales).toBe(false);
    expect(permissions.hasPermission).toHaveBeenCalledWith('view_sales');

    permissions.hasPermission.mockReturnValue(true);
    expect(component.canViewSales).toBe(true);
  });

  it('requires a written note and refreshes the exception queue after an audited resolution', async () => {
    const exception = {
      kind: 'LATE_PAYMENT_APPROVAL', title: 'Pago tardío', detail: 'Verificar', route: '/sales/view/sale-1',
      sale_id: 'sale-1', audit_event_id: 'audit-1', manual_resolution_required: true
    };
    const service = {
      getStorefronts: vi.fn().mockReturnValue(of([])),
      getOperationExceptions: vi.fn().mockReturnValue(of({ storefront_exceptions: [exception], integration_failures: [], storefront_exception_count: 1, integration_failure_count: 0 })),
      resolveLatePaymentAlert: vi.fn().mockReturnValue(of({ resolved: true, audit_event_id: 'audit-1' }))
    };
    const swal = {
      input: vi.fn().mockResolvedValue({ isConfirmed: true, value: 'Verificado con proveedor.' }),
      success: vi.fn(), error: vi.fn()
    };
    await TestBed.configureTestingModule({
      imports: [EcommerceOverviewComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: service },
        { provide: EcommerceContextService, useValue: { resolveSelectedStorefront: () => '' } },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: SweetAlertService, useValue: swal }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceOverviewComponent());
    component.ngOnInit();
    await component.resolveLatePaymentAlert(exception);

    expect(service.resolveLatePaymentAlert).toHaveBeenCalledWith('audit-1', 'Verificado con proveedor.');
    expect(service.getOperationExceptions).toHaveBeenCalledTimes(2);
    expect(swal.success).toHaveBeenCalled();
  });

  it('keeps successful sections visible and retries only the failed resource', async () => {
    const store = { id: 'store-1', name: 'Lumefy', subdomain: 'lumefy', is_enabled: true, theme_key: 'default', language: 'es', currency: 'COP', fulfillment_warehouse_id: 'warehouse-1' };
    const service = {
      getStorefronts: vi.fn().mockReturnValue(of([store])),
      getOperationExceptions: vi.fn().mockReturnValue(of({ storefront_exceptions: [], integration_failures: [], storefront_exception_count: 0, integration_failure_count: 0 })),
      getCollections: vi.fn().mockReturnValue(of([{ id: 'collection-1', is_visible: true }])),
      getPaymentGateways: vi.fn().mockReturnValue(of([{ id: 'gateway-1', is_enabled: true, is_sandbox: false, display_name: 'Pago' }])),
      getPublishedProducts: vi.fn().mockReturnValue(of([{ id: 'product-1' }])),
      getNavigation: vi.fn().mockReturnValue(of([{ id: 'nav-1', is_visible: true }])),
      getDomains: vi.fn().mockReturnValue(throwError(() => ({ error: { detail: 'DNS no disponible' } }))),
      getReadiness: vi.fn().mockReturnValue(of({ ready: false, sandbox_ready: false, issues: [], published_products: 1, production_payment_gateways: 1, out_of_stock_products: 0 }))
    };
    await TestBed.configureTestingModule({
      imports: [EcommerceOverviewComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: service },
        { provide: EcommerceContextService, useValue: { resolveSelectedStorefront: () => 'store-1' } },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: SweetAlertService, useValue: { error: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceOverviewComponent());
    component.ngOnInit();

    expect(component.collections).toHaveLength(1);
    expect(component.paymentGateways).toHaveLength(1);
    expect(component.publishedCount).toBe(1);
    expect(component.metricErrors).toEqual([{ key: 'domains', label: 'Dominios', message: 'DNS no disponible' }]);

    service.getDomains.mockReturnValue(of([{ id: 'domain-1', is_verified: true }]));
    component.retryMetric('domains');

    expect(component.domains).toHaveLength(1);
    expect(component.metricErrors).toEqual([]);
    expect(service.getDomains).toHaveBeenCalledTimes(2);
    expect(service.getCollections).toHaveBeenCalledTimes(1);
    expect(component.collections).toHaveLength(1);
  });

  it('distinguishes exception load errors from an empty result and retries without discarding prior data', async () => {
    const knownException = {
      kind: 'ORDER_PAYMENT_NO_STOCK', title: 'Pago sin stock', detail: 'Revisar pedido', route: '/sales',
      sale_id: 'sale-12345678', amount: 100, manual_resolution_required: false
    };
    const empty = { storefront_exceptions: [], integration_failures: [], storefront_exception_count: 0, integration_failure_count: 0 };
    const service = {
      getStorefronts: vi.fn().mockReturnValue(of([])),
      getOperationExceptions: vi.fn()
        .mockReturnValueOnce(of({ storefront_exceptions: [knownException], integration_failures: [], storefront_exception_count: 1, integration_failure_count: 0 }))
        .mockReturnValueOnce(throwError(() => new Error('offline')))
        .mockReturnValueOnce(of(empty)),
      getCollections: vi.fn(), getPaymentGateways: vi.fn(), getPublishedProducts: vi.fn(),
      getNavigation: vi.fn(), getDomains: vi.fn(), getReadiness: vi.fn()
    };
    await TestBed.configureTestingModule({
      providers: [
        { provide: StorefrontAdminService, useValue: service },
        { provide: EcommerceContextService, useValue: { resolveSelectedStorefront: () => '' } },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: SweetAlertService, useValue: { error: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceOverviewComponent());
    component.ngOnInit();
    expect(component.operationExceptions.storefront_exceptions).toHaveLength(1);
    expect(component.exceptionLoadError).toBeNull();

    component.retryOperationExceptions();
    expect(component.exceptionLoadError).toBe('No se pudieron cargar las excepciones de operación.');
    expect(component.operationExceptions.storefront_exceptions).toHaveLength(1);

    component.retryOperationExceptions();
    expect(component.exceptionLoadError).toBeNull();
    expect(component.operationExceptions.storefront_exceptions).toHaveLength(0);
    expect(component.operationExceptions.integration_failures).toHaveLength(0);
    expect(service.getOperationExceptions).toHaveBeenCalledTimes(3);
  });
});
