import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ActivatedRoute, convertToParamMap } from '@angular/router';

import { ExportService } from '../../../core/services/export.service';
import { AuthService } from '../../../core/services/auth.service';
import { AppMarketplaceService } from '../../../core/services/app-marketplace.service';
import { IntegrationService } from '../../../core/services/integration.service';
import { PermissionService } from '../../../core/services/permission.service';
import { Sale, SaleService } from '../../../core/services/sale.service';
import { StorefrontAdminService } from '../../../core/services/storefront-admin.service';
import { SalesListComponent } from './sales-list.component';

describe('SalesListComponent request ordering', () => {
  it('exports the same search and operational filters as the list', () => {
    const download = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: SaleService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: {} }, { provide: ExportService, useValue: { download } },
      { provide: IntegrationService, useValue: {} }, { provide: StorefrontAdminService, useValue: {} },
      { provide: AuthService, useValue: {} }, { provide: AppMarketplaceService, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesListComponent());
    component.searchQuery = ' Cliente QA ';
    component.filterBranchId = 'branch-qa';
    component.pendingOnly = true;
    component.filterStatus = 'CONFIRMED';
    component.exportData('csv');
    expect(download).toHaveBeenCalledWith('/sales/export', 'csv', {
      status:'CONFIRMED', branch_id:'branch-qa', actionable_only:'true', search:'Cliente QA'
    });
  });

  it('loads the pending-only route using the backend lifecycle filter', () => {
    const getSales = vi.fn().mockReturnValue(of([]));
    const queryParamMap = of(convertToParamMap({ pending: '1', branch_id: 'branch-one' }));
    TestBed.configureTestingModule({
      imports: [SalesListComponent],
      providers: [
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({ pending: '1', branch_id: 'branch-one' }) }, queryParamMap } },
        { provide: SaleService, useValue: { getSales } },
        { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: {} },
        { provide: AppMarketplaceService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])) } },
        { provide: StorefrontAdminService, useValue: {} }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new SalesListComponent());
    component.ngOnInit();

    expect(component.pendingOnly).toBe(true);
    expect(getSales).toHaveBeenCalledWith('', undefined,
      expect.objectContaining({ actionableOnly: true, branchId: 'branch-one' }), 0, 51, true);
  });

  it('searches by customer/reference with existing filters and resets to the first page', () => {
    const getSales = vi.fn().mockReturnValue(of([]));
    TestBed.configureTestingModule({
      imports: [SalesListComponent],
      providers: [
        { provide: SaleService, useValue: { getSales } },
        { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: { listSources: vi.fn().mockReturnValue(of([])) } },
        { provide: AppMarketplaceService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])) } },
        { provide: StorefrontAdminService, useValue: {} }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new SalesListComponent());
    component.pageIndex = 3;
    component.filterStatus = 'QUOTE';
    component.searchQuery = '  Cliente local  ';
    component.submitSearch();

    expect(component.pageIndex).toBe(0);
    expect(getSales).toHaveBeenCalledWith('QUOTE', undefined, expect.objectContaining({ search: 'Cliente local' }), 0, 51, true);
    expect(component.activeFilterCount).toBe(1);
    component.clearSearch();
    expect(component.searchQuery).toBe('');
    expect(getSales).toHaveBeenLastCalledWith('QUOTE', undefined, expect.objectContaining({ search: undefined }), 0, 51, true);
  });

  it('does not request storefronts for a sales manager without storefront permission', () => {
    const getStorefronts = vi.fn().mockReturnValue(of([]));
    const listSources = vi.fn().mockReturnValue(of([]));
    const saleService = { getSales: vi.fn().mockReturnValue(of([])) };
    TestBed.configureTestingModule({
      imports: [SalesListComponent],
      providers: [
        { provide: SaleService, useValue: saleService },
        { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
        { provide: PermissionService, useValue: { hasPermission: (permission: string) => ['view_sales', 'manage_company'].includes(permission) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: { listSources } },
        { provide: AppMarketplaceService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])) } },
        { provide: StorefrontAdminService, useValue: { getStorefronts } }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new SalesListComponent());
    component.ngOnInit();

    expect(listSources).toHaveBeenCalledOnce();
    expect(getStorefronts).not.toHaveBeenCalled();
  });

  it('loads storefront filters only when the ecommerce app is enabled', () => {
    const getStorefronts = vi.fn().mockReturnValue(of([]));
    const getAvailability = vi.fn().mockReturnValue(of([{ slug: 'ecommerce', is_enabled: false }]));
    TestBed.configureTestingModule({
      imports: [SalesListComponent],
      providers: [
        { provide: SaleService, useValue: { getSales: vi.fn().mockReturnValue(of([])) } },
        { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
        { provide: PermissionService, useValue: { hasPermission: (permission: string) => permission === 'view_storefront' } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: {} },
        { provide: AppMarketplaceService, useValue: { getAvailability } },
        { provide: StorefrontAdminService, useValue: { getStorefronts } }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new SalesListComponent());
    component.ngOnInit();
    expect(getAvailability).toHaveBeenCalledOnce();
    expect(getStorefronts).not.toHaveBeenCalled();
  });

  it('shows a recoverable load error, then presents the empty state after retry', async () => {
    const saleService = {
      getSales: vi.fn()
        .mockReturnValueOnce(throwError(() => ({ error: { detail: 'Servicio temporalmente no disponible' } })))
        .mockReturnValueOnce(of([]))
    };
    await TestBed.configureTestingModule({
      imports: [SalesListComponent],
      providers: [
        { provide: SaleService, useValue: saleService },
        { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: {} },
        { provide: AppMarketplaceService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])) } },
        { provide: StorefrontAdminService, useValue: {} }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new SalesListComponent());
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    component.loadSales();
    expect(component.loadError).toBe('Servicio temporalmente no disponible');
    expect(component.loading).toBe(false);
    expect(component.sales).toEqual([]);

    component.loadSales(false); // Same action used by the visible request-feedback retry.
    expect(saleService.getSales).toHaveBeenCalledTimes(2);
    expect(component.loadError).toBeNull();
    expect(component.loading).toBe(false);
    expect(component.sales).toEqual([]);
    expect(component.emptyStateMessage).toContain('No hay pedidos');
    logError.mockRestore();
  });

  it('keeps the latest filter results when earlier requests resolve afterward', async () => {
    const responses: Subject<Sale[]>[] = [];
    const requestedStatuses: (string | undefined)[] = [];
    const saleService = {
      getSales: vi.fn((status?: string) => {
        requestedStatuses.push(status);
        const response = new Subject<Sale[]>();
        responses.push(response);
        return response;
      })
    };

    await TestBed.configureTestingModule({
      imports: [SalesListComponent],
      providers: [
        { provide: SaleService, useValue: saleService },
        { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: {} },
        { provide: AppMarketplaceService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])) } },
        { provide: StorefrontAdminService, useValue: {} }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new SalesListComponent());
    component.filterStatus = 'DRAFT';
    component.loadSales();
    component.filterStatus = 'CONFIRMED';
    component.loadSales();

    const newerSale = { id: 'newer-filter-result' } as Sale;
    const staleSale = { id: 'stale-filter-result' } as Sale;
    responses[1].next([newerSale]);
    responses[0].next([staleSale]);

    expect(requestedStatuses).toEqual(['DRAFT', 'CONFIRMED']);
    expect(component.sales).toEqual([newerSale]);
    expect(component.loading).toBe(false);
  });

  it('keeps previously loaded filter catalogs and exposes retryable errors when optional lookups fail', async () => {
    const saleService = { getSales: vi.fn() };
    const storefrontService = { getStorefronts: vi.fn().mockReturnValue(throwError(() => new Error('offline'))) };
    const integrationService = { listSources: vi.fn().mockReturnValue(throwError(() => new Error('offline'))) };
    await TestBed.configureTestingModule({
      providers: [
        { provide: SaleService, useValue: saleService },
        { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: integrationService },
        { provide: AppMarketplaceService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])) } },
        { provide: StorefrontAdminService, useValue: storefrontService }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new SalesListComponent());
    const storefront = { id: 'store-previously-loaded' } as never;
    const source = { id: 'source-previously-loaded', provider_key: 'eleganthome', is_active: true } as never;
    component.storefronts = [storefront];
    component.elegantHomeSources = [source];
    component.loadStorefronts();
    component.loadElegantHomeSources();

    expect(component.storefronts).toEqual([storefront]);
    expect(component.storefrontsLoadError).toContain('No se pudieron consultar las tiendas');
    expect(component.elegantHomeSources).toEqual([source]);
    expect(component.elegantHomeSourcesLoadError).toContain('No se pudo verificar');
  });
});
