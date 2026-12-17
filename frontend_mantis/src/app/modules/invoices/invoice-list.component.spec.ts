import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../core/services/permission.service';
import { AuthService } from '../../core/services/auth.service';
import { InvoiceService } from '../../core/services/invoice.service';
import { InvoiceListComponent } from './invoice-list.component';

describe('InvoiceListComponent loading states', () => {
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
    expect(service.list).toHaveBeenLastCalledWith('SALE', 'POSTED');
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
      expect(list).toHaveBeenCalledWith(expected[0], undefined);
    }
  });
});
