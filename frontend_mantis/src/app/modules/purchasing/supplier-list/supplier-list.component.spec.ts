import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../../core/services/permission.service';
import { SupplierService } from '../../../core/services/supplier.service';
import { SupplierListComponent } from './supplier-list.component';

describe('SupplierListComponent loading states', () => {
  it('keeps the latest search when older requests finish later', () => {
    const first = new Subject<never[]>();
    const second = new Subject<never[]>();
    const service = { getSuppliers: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second) };
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SupplierListComponent());
    component.loadSuppliers();
    component.search = 'Norte';
    component.loadSuppliers();
    second.next([]);
    first.error(new Error('Respuesta antigua'));
    expect(service.getSuppliers).toHaveBeenLastCalledWith('Norte', 0, 51);
    expect(component.loadError).toBe('');
    expect(component.isLoading).toBe(false);
  });

  it('distinguishes a failed supplier request from a real empty result and retries', () => {
    const service = { getSuppliers: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn(), markForCheck: vi.fn() } },
      { provide: PermissionService, useValue: { hasPermission: () => false } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SupplierListComponent());
    component.loadSuppliers();
    expect(component.loadError).toBeTruthy();
    component.loadSuppliers();
    expect(component.loadError).toBe('');
    expect(component.suppliers).toEqual([]);
  });
});
