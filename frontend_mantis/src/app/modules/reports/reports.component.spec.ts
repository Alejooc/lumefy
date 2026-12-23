import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ReportsModule } from './reports.module';
import { ReportsComponent } from './reports.component';

describe('ReportsComponent loading states', () => {
  it('ignores late values from an older filter request', async () => {
    const requests: Subject<unknown>[] = [];
    const api = { get: vi.fn(() => {
      const request = new Subject<unknown>();
      requests.push(request);
      return request;
    }) };
    await TestBed.configureTestingModule({
      imports: [ReportsModule],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ReportsComponent());
    component.loadData();
    component.filterBranchId = 'branch-new';
    component.loadData();
    const latest = requests.slice(8);
    latest[0].next([]);
    latest[1].next([]);
    latest[2].next({ total_items: 3, total_value: 60, low_stock_items: 0 });
    latest[3].next({ revenue: 0, cost: 0, profit: 0, margin: 0 });
    latest[4].next([]);
    latest[5].next([]);
    latest[6].next({});
    latest[7].next({});
    expect(component.inventoryValue.total_value).toBe(60);
    expect(component.isLoading).toBe(false);
    requests[2].next({ total_items: 99, total_value: 999, low_stock_items: 0 });
    expect(component.inventoryValue.total_value).toBe(60);
    expect(api.get).toHaveBeenCalledWith('/reports/inventory-value?branch_id=branch-new');
  });

  it('identifies partial report failures and retries without losing the selected filters or tab', async () => {
    const api = { get: vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of([]))
      .mockReturnValueOnce(of({ total_items: 0, total_value: 0, low_stock_items: 0 }))
      .mockReturnValueOnce(of({ revenue: 0, cost: 0, profit: 0, margin: 0 }))
      .mockReturnValueOnce(of([]))
      .mockReturnValueOnce(of([]))
      .mockReturnValueOnce(of({}))
      .mockReturnValueOnce(of({}))
      .mockReturnValue(of([])) };
    await TestBed.configureTestingModule({
      imports: [ReportsModule],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ReportsComponent());
    component.filterDays = 'custom';
    component.filterStartDate = '2026-09-01';
    component.filterEndDate = '2026-09-30';
    component.filterBranchId = 'branch-42';
    component.activeTab = 'inventario';

    component.loadData();
    expect(component.reportLoadErrors).toEqual(['Evolución de ingresos']);
    expect(component.isLoading).toBe(false);
    expect(component.filterDays).toBe('custom');
    expect(component.filterStartDate).toBe('2026-09-01');
    expect(component.filterEndDate).toBe('2026-09-30');
    expect(component.filterBranchId).toBe('branch-42');
    expect(component.activeTab).toBe('inventario');

    component.applyFilters();
    expect(component.reportLoadErrors).toEqual([]);
    expect(component.isLoading).toBe(false);
    expect(component.filterBranchId).toBe('branch-42');
    expect(component.activeTab).toBe('inventario');
    expect(api.get).toHaveBeenCalledTimes(16);
    expect(api.get).toHaveBeenLastCalledWith('/reports/pos-operations?target_date=2026-09-30&branch_id=branch-42');
  });

  it('sends custom date bounds as company wall time and daily reports use the company calendar', async () => {
    await TestBed.configureTestingModule({
      imports: [ReportsModule],
      providers: [
        { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([])) } },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ReportsComponent());
    component.filterDays = 'custom';
    component.filterStartDate = '2026-11-01';
    component.filterEndDate = '2026-11-30';
    component.companyTimezone = 'America/New_York';

    expect(component.getQueryParams()).toBe('?days=30&start_date=2026-11-01T00:00:00&end_date=2026-11-30T23:59:59.999999');
    expect(component.getDailyCloseParams()).toBe('?target_date=2026-11-30');
    expect(component.getPosOperationsParams()).toBe('?target_date=2026-11-30');
  });

  it('exports quoted UTF-8 CSV with currency and protects formula-like product names', async () => {
    await TestBed.configureTestingModule({
      imports: [ReportsModule],
      providers: [
        { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([])) } },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ReportsComponent());
    component.currencySymbol = '€';
    component.topProducts = [{ name: '\n=1+1, "azul"', quantity: 2, revenue: 10 }];
    const oldCreate = Object.getOwnPropertyDescriptor(URL, 'createObjectURL');
    const oldRevoke = Object.getOwnPropertyDescriptor(URL, 'revokeObjectURL');
    let csvBlob: Blob | undefined;
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn((blob: Blob) => { csvBlob = blob; return 'blob:reports'; }) });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    try {
      component.exportToCSV('top-products');
      const bytes = await new Promise<Uint8Array>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
        reader.readAsArrayBuffer(csvBlob as Blob);
      });
      expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
      const csv = new TextDecoder().decode(bytes.slice(3));
      expect(csv).toContain('Ingresos (€)');
      expect(csv).toContain('"\'\n=1+1, ""azul"""');
      expect(click).toHaveBeenCalledOnce();
    } finally {
      click.mockRestore();
      if (oldCreate) Object.defineProperty(URL, 'createObjectURL', oldCreate); else delete (URL as unknown as { createObjectURL?: unknown }).createObjectURL;
      if (oldRevoke) Object.defineProperty(URL, 'revokeObjectURL', oldRevoke); else delete (URL as unknown as { revokeObjectURL?: unknown }).revokeObjectURL;
    }
  });
});
