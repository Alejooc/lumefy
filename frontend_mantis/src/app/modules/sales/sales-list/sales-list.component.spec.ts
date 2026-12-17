import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ExportService } from '../../../core/services/export.service';
import { IntegrationService } from '../../../core/services/integration.service';
import { PermissionService } from '../../../core/services/permission.service';
import { Sale, SaleService } from '../../../core/services/sale.service';
import { StorefrontAdminService } from '../../../core/services/storefront-admin.service';
import { SalesListComponent } from './sales-list.component';

describe('SalesListComponent request ordering', () => {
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
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: {} },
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
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: {} },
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
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} },
        { provide: IntegrationService, useValue: integrationService },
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
