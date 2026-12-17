import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../../core/services/permission.service';
import { SupplierService } from '../../../core/services/supplier.service';
import { SupplierListComponent } from './supplier-list.component';

describe('SupplierListComponent loading states', () => {
  it('distinguishes a failed supplier request from a real empty result and retries', () => {
    const service = { getSuppliers: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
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
