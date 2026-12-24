import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { SupplierViewComponent } from './supplier-view.component';

describe('Supplier detail recovery', () => {
  const create = (get: ReturnType<typeof vi.fn>, hasPermission: (permission: string) => boolean = () => false) => {
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ApiService, useValue: { get } },
      { provide: AuthService, useValue: { currentUserValue: null } },
      { provide: PermissionService, useValue: { hasPermission } },
      { provide: SweetAlertService, useValue: { error: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SupplierViewComponent());
    component.supplierId = 'supplier-1';
    return component;
  };

  it('retries a temporary failure', () => {
    const supplier = { id: 'supplier-1', name: 'Test' };
    const get = vi.fn().mockReturnValueOnce(throwError(() => ({ status: 503 }))).mockReturnValueOnce(of(supplier));
    const component = create(get);
    component.loadSupplier();
    expect(component.supplierLoadError).toBeTruthy();
    expect(component.supplierCanRetry).toBe(true);
    component.loadSupplier();
    expect(component.supplier).toBe(supplier);
    expect(component.supplierLoadError).toBe('');
  });

  it.each([403, 404])('does not offer retry for %s', status => {
    const component = create(vi.fn().mockReturnValue(throwError(() => ({ status }))));
    component.loadSupplier();
    expect(component.supplierCanRetry).toBe(false);
    expect(component.isLoading).toBe(false);
  });

  it('loads purchases scoped to the selected supplier', () => {
    const get = vi.fn().mockReturnValue(of([]));
    const component = create(get, permission => permission === 'view_inventory');
    component.loadPurchases();
    expect(get).toHaveBeenCalledWith('/purchases/?supplier_id=supplier-1&limit=100');
    expect(component.isLoadingPurchases).toBe(false);
  });

  it('shows only connections explicitly linked to the selected supplier', () => {
    const get = vi.fn().mockReturnValue(of([
      { id: 'source-own', name: 'App propia', provider_key: 'custom_rest', status: 'ACTIVE', default_supplier_id: 'supplier-1' },
      { id: 'source-other', name: 'Otra conexión', provider_key: 'custom_rest', status: 'ACTIVE', default_supplier_id: 'supplier-2' },
      { id: 'source-analytics', name: 'Analítica', provider_key: 'analytics', status: 'ACTIVE', default_supplier_id: null }
    ]));
    const component = create(get, permission => permission === 'manage_company');
    component.loadSupplierConnections();
    expect(get).toHaveBeenCalledWith('/integrations/sources');
    expect(component.supplierConnections.map(source => source.id)).toEqual(['source-own']);
  });

  it('traps Tab in the payment dialog and closes it with Escape', () => {
    const component = create(vi.fn());
    const dialog = document.createElement('div');
    const first = document.createElement('button');
    const last = document.createElement('button');
    dialog.append(first, last);
    document.body.append(dialog);
    const keydown = (key: string, shiftKey = false) => ({
      currentTarget: dialog,
      key,
      shiftKey,
      preventDefault: vi.fn()
    } as unknown as KeyboardEvent);
    try {
      first.focus();
      const backward = keydown('Tab', true);
      component.onPaymentModalKeydown(backward);
      expect(document.activeElement).toBe(last);
      expect(backward.preventDefault).toHaveBeenCalled();

      last.focus();
      const forward = keydown('Tab');
      component.onPaymentModalKeydown(forward);
      expect(document.activeElement).toBe(first);
      expect(forward.preventDefault).toHaveBeenCalled();

      component.showPaymentModal = true;
      component.onPaymentModalKeydown(keydown('Escape'));
      expect(component.showPaymentModal).toBe(false);
    } finally {
      dialog.remove();
    }
  });
});
