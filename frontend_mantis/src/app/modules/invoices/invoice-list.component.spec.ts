import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../core/services/permission.service';
import { AuthService } from '../../core/services/auth.service';
import { Invoice, InvoiceService } from '../../core/services/invoice.service';
import { InvoiceListComponent } from './invoice-list.component';
import { SaleService } from '../../core/services/sale.service';
import { PurchaseService } from '../../core/services/purchase.service';

describe('InvoiceListComponent loading states', () => {
  it('debounces search and ignores responses for earlier filters', () => {
    vi.useFakeTimers();
    try {
      const old = new Subject<Invoice[]>(), current = new Subject<Invoice[]>();
      const list = vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(current);
      TestBed.configureTestingModule({ providers: [
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
        { provide: InvoiceService, useValue: { list } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
      ] });
      const component = TestBed.runInInjectionContext(() => new InvoiceListComponent());
      component.loadInvoices();
      component.searchInvoices('FAC');
      component.searchInvoices('FAC-52');
      old.next([{ id: 'old' } as Invoice]);
      expect(component.invoices).toEqual([]);
      vi.advanceTimersByTime(300);
      expect(list).toHaveBeenLastCalledWith(undefined, undefined, 0, 100, 'FAC-52');
      current.next([{ id: 'new', sale_id: 'sale-1' } as Invoice]);
      expect(component.invoices[0].id).toBe('new');
      expect(component.sourceAlreadyInvoiced('sale-1', 'SALE')).toBe(true);
      component.ngOnDestroy();
    } finally { vi.useRealTimers(); }
  });
  it('preserves filters and distinguishes request failure from a successful empty result', async () => {
    const service = { list: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: InvoiceService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new InvoiceListComponent());
    component.filterType = 'SALE';
    component.filterStatus = 'POSTED';
    component.loadInvoices();
    expect(component.loadError).toBeTruthy();
    expect(component.hasLoaded).toBe(false);

    component.loadInvoices();
    expect(service.list).toHaveBeenLastCalledWith('SALE', 'POSTED', 0, 100, '');
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    expect(component.invoices).toEqual([]);
  });
});

describe('InvoiceListComponent permissions', () => {
  it.each([
    [['manage_sales'], ['SALE']],
    [['manage_inventory'], ['PURCHASE']],
    [['manage_sales', 'manage_inventory'], ['SALE', 'PURCHASE']],
    [['manage_company'], ['SALE', 'PURCHASE']],
    [[], []]
  ])('shows allowed types for %s', async (permissions, expected) => {
    const list = vi.fn().mockReturnValue(of([]));
    await TestBed.configureTestingModule({ providers: [
      { provide: PermissionService, useValue: { hasPermission: (key: string) => permissions.includes(key) } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: InvoiceService, useValue: { list } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new InvoiceListComponent());
    component.ngOnInit();
    expect(component.invoiceTypes).toEqual(expected);
    if (expected.length === 1) {
      expect(component.sourceType).toBe(expected[0]);
      expect(list).toHaveBeenCalledWith(expected[0], undefined, 0, 100, '');
    }
  });
});

describe('InvoiceListComponent pagination', () => {
  it('requests and appends the next page without clearing the current invoices', async () => {
    const first = Array.from({ length: 100 }, (_, index) => ({ id: `i-${index}`, number: `${index}` }));
    const next = [{ id: 'i-100', number: '100' }];
    const list = vi.fn().mockReturnValueOnce(of(first)).mockReturnValueOnce(of(next));
    await TestBed.configureTestingModule({ providers: [
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: InvoiceService, useValue: { list } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new InvoiceListComponent());
    component.loadInvoices();
    expect(component.hasMore).toBe(true);
    component.loadMoreInvoices();
    expect(list).toHaveBeenLastCalledWith(undefined, undefined, 100, 100, '');
    expect(component.invoices).toHaveLength(101);
    expect(component.hasMore).toBe(false);
  });

  it('keeps loaded invoices after a next-page error and allows a retry', async () => {
    const first = Array.from({ length: 100 }, (_, index) => ({ id: `i-${index}`, number: `${index}` }));
    const list = vi.fn().mockReturnValueOnce(of(first))
      .mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([{ id: 'i-100' }]));
    await TestBed.configureTestingModule({ providers: [
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: InvoiceService, useValue: { list } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new InvoiceListComponent());
    component.loadInvoices();
    component.loadMoreInvoices();
    expect(component.invoices).toHaveLength(100);
    expect(component.loadMoreError).toContain('No se pudieron cargar más');
    component.retryMoreInvoices();
    expect(component.invoices).toHaveLength(101);
    expect(component.loadMoreError).toBe('');
  });
});

describe('InvoiceListComponent source lookup', () => {
  async function sourceComponent(sales: ReturnType<typeof vi.fn>, purchases: ReturnType<typeof vi.fn>) {
    await TestBed.configureTestingModule({ providers: [
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: InvoiceService, useValue: { list: vi.fn().mockReturnValue(of([])) } },
      { provide: SaleService, useValue: { getSales: sales } },
      { provide: PurchaseService, useValue: { getPurchases: purchases } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    return TestBed.runInInjectionContext(() => new InvoiceListComponent());
  }

  it('searches only confirmed sales remotely and selects a human-readable source', async () => {
    const sales = vi.fn().mockReturnValue(of([{ id: 'sale-123456789', status: 'CONFIRMED', total: 85,
      created_at: '2026-12-22T10:00:00Z', client: { name: 'Ana Pérez' }, branch: { name: 'Centro' } }]));
    const component = await sourceComponent(sales, vi.fn());
    component.sourceSearch = 'Ana';
    component.sourceType = 'SALE';
    component.loadSourceOptions();

    expect(sales).toHaveBeenCalledWith('CONFIRMED', undefined, { search: 'Ana' }, 0, 100, true);
    expect(component.sourceOptions[0]).toMatchObject({ reference: 'Venta sale-123', party: 'Ana Pérez', branch: 'Centro' });
    component.selectSource(component.sourceOptions[0]);
    expect(component.sourceId).toBe('sale-123456789');
  });

  it('searches received purchases and reports a retryable source lookup failure', async () => {
    const purchases = vi.fn().mockReturnValueOnce(of([{ id: 'purchase-123456789', status: 'RECEIVED',
      total_amount: 125, order_date: '2026-12-22T10:00:00Z', reference_number: 'OC-123',
      supplier: { name: 'Proveedor local' }, branch: { name: 'Norte' } }]))
      .mockReturnValueOnce(throwError(() => new Error('offline')));
    const component = await sourceComponent(vi.fn(), purchases);
    component.sourceType = 'PURCHASE';
    component.sourceSearch = 'Proveedor';
    component.loadSourceOptions();
    expect(purchases).toHaveBeenCalledWith('RECEIVED', 'Proveedor', 0, 100);
    expect(component.sourceOptions[0]).toMatchObject({ reference: 'OC-123', party: 'Proveedor local', branch: 'Norte' });
    component.selectSource(component.sourceOptions[0]);
    component.loadSourceOptions();
    expect(component.sourceError).toContain('Intenta de nuevo');
    expect(component.sourceId).toBe('');
  });

  it('marks an already invoiced source so the UI can block a duplicate', async () => {
    const component = await sourceComponent(vi.fn(), vi.fn());
    component.invoices = [{ id: 'invoice-1', number: 'FV-1', type: 'SALE', status: 'DRAFT', sale_id: 'sale-1',
      issue_date: '2026-12-22', total: 10, amount_paid: 0, items: [], payments: [] } as Invoice];
    vi.mocked(TestBed.inject(InvoiceService).list).mockReturnValue(of(component.invoices));
    component.loadInvoices();
    expect(component.sourceAlreadyInvoiced('sale-1', 'SALE')).toBe(true);
    expect(component.sourceAlreadyInvoiced('purchase-1', 'PURCHASE')).toBe(false);
  });
});
