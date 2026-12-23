import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { Subject, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { InvoiceService } from '../../../core/services/invoice.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { Sale, SaleService } from '../../../core/services/sale.service';
import { LogisticsService } from '../../logistics/logistics.service';
import { SalesViewComponent } from './sales-view.component';

describe('SalesViewComponent route request ordering', () => {
  it('formats the same UTC instant in the configured company time zone', () => {
    const company = { timezone: 'America/Bogota' };
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => null }) } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: {} },
      { provide: LogisticsService, useValue: {} },
      { provide: InvoiceService, useValue: {} },
      { provide: AuthService, useValue: { currentCompanyValue: company } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesViewComponent());
    const instant = '2026-12-18T02:00:00Z';
    expect(component.formatSaleDate(instant)).toContain('17 de dic de 2026');
    company.timezone = 'UTC';
    expect(component.formatSaleDate(instant)).toContain('18 de dic de 2026');
  });

  it('traps Tab in the delivery dialog and closes it with Escape', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => null }) } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: {} },
      { provide: LogisticsService, useValue: {} },
      { provide: InvoiceService, useValue: {} },
      { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesViewComponent());
    expect(component.getTimelineTitle('Picking iniciado')).toBe('Preparación iniciada');
    expect(component.getTimelineDescription('El estado cambió de DRAFT a PICKING.'))
      .toBe('El estado cambió de Borrador a En preparación.');
    const dialog = document.createElement('div');
    const first = document.createElement('button');
    const last = document.createElement('button');
    dialog.append(first, last);
    document.body.append(dialog);
    const keydown = (key: string, shiftKey = false) => ({
      currentTarget: dialog, key, shiftKey, preventDefault: vi.fn()
    } as unknown as KeyboardEvent);
    try {
      first.focus();
      component.onDeliveryModalKeydown(keydown('Tab', true));
      expect(document.activeElement).toBe(last);
      last.focus();
      component.onDeliveryModalKeydown(keydown('Tab'));
      expect(document.activeElement).toBe(first);
      component.showDeliveryModal = true;
      component.onDeliveryModalKeydown(keydown('Escape'));
      expect(component.showDeliveryModal).toBe(false);
    } finally {
      dialog.remove();
    }
  });

  it('clears the previous sale and ignores responses from an older route', () => {
    const routeParams = new Subject<ParamMap>();
    const saleResponses: Subject<Sale>[] = [];
    const saleService = {
      getSale: vi.fn(() => {
        const response = new Subject<Sale>();
        saleResponses.push(response);
        return response;
      }),
      getTimeline: vi.fn(() => of([]))
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: routeParams.asObservable() } },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: SaleService, useValue: saleService },
        { provide: LogisticsService, useValue: { getPackages: () => of([]) } },
        { provide: InvoiceService, useValue: {} },
        { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new SalesViewComponent());

    component.ngOnInit();
    routeParams.next({ get: () => 'sale-a' } as unknown as ParamMap);
    saleResponses[0].next({ id: 'sale-a' } as Sale);
    component.showDeliveryModal = true;
    component.isSubmittingDelivery = true;
    routeParams.next({ get: () => 'sale-b' } as unknown as ParamMap);
    expect(component.sale).toBeNull();
    expect(component.showDeliveryModal).toBe(false);
    expect(component.isSubmittingDelivery).toBe(false);
    saleResponses[1].next({ id: 'sale-b' } as Sale);
    saleResponses[0].next({ id: 'sale-a-stale' } as Sale);

    expect(component.sale?.id).toBe('sale-b');
    expect(component.loading).toBe(false);
  });

  it('surfaces timeline and package-load failures instead of showing successful empty counts', () => {
    const saleService = {
      getSale: vi.fn(() => of({ id: 'sale-packing', status: 'PACKING', items: [] } as unknown as Sale)),
      getTimeline: vi.fn(() => throwError(() => new Error('offline')))
    };
    const logistics = { getPackages: vi.fn(() => throwError(() => new Error('offline'))) };
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => 'sale-packing' }) } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: saleService },
      { provide: LogisticsService, useValue: logistics },
      { provide: InvoiceService, useValue: {} },
      { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesViewComponent());

    component.loadSale('sale-packing');

    expect(component.timelineLoadError).toBeTruthy();
    expect(component.timelineLoaded).toBe(false);
    expect(component.packagesLoadError).toBeTruthy();
    expect(component.packagesLoaded).toBe(false);
  });

  it('loads packed quantities for completed sales', () => {
    const saleService = {
      getSale: vi.fn(() => of({ id: 'sale-completed', status: 'COMPLETED', items: [{ id: 'line-1', quantity: 2 }] } as unknown as Sale)),
      getTimeline: vi.fn(() => of([]))
    };
    const logistics = {
      getPackages: vi.fn(() => of([{ items: [{ sale_item_id: 'line-1', quantity: 2 }] }]))
    };
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => 'sale-completed' }) } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: saleService },
      { provide: LogisticsService, useValue: logistics },
      { provide: InvoiceService, useValue: {} },
      { provide: AuthService, useValue: { currentCompanyValue: { timezone: 'America/Bogota' } } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesViewComponent());

    component.loadSale('sale-completed');

    expect(logistics.getPackages).toHaveBeenCalledWith('sale-completed');
    expect(component.packagesLoaded).toBe(true);
    expect(component.packedQuantities['line-1']).toBe(2);
  });
});
