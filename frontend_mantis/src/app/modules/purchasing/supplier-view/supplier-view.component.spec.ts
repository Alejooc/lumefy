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
  const create = (get: ReturnType<typeof vi.fn>, hasPermission: (permission: string) => boolean = () => false, post = vi.fn()) => {
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ApiService, useValue: { get, post } },
      { provide: AuthService, useValue: { currentUserValue: null } },
      { provide: PermissionService, useValue: { hasPermission } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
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
    expect(get).toHaveBeenCalledWith('/purchases/?supplier_id=supplier-1&skip=0&limit=51', undefined, true);
    expect(component.isLoadingPurchases).toBe(false);
  });

  it('pages purchases for the selected supplier', () => {
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: 'purchase-' + i }));
    const get = vi.fn().mockReturnValueOnce(of(rows)).mockReturnValueOnce(of(rows.slice(50)));
    const component = create(get, permission => permission === 'view_inventory');
    component.loadPurchases();
    expect(component.purchases).toHaveLength(50);
    expect(component.hasNextPurchases).toBe(true);
    component.changePurchasePage(1);
    expect(get).toHaveBeenLastCalledWith('/purchases/?supplier_id=supplier-1&skip=50&limit=51', undefined, true);
    expect(component.purchases).toHaveLength(1);
    expect(component.hasNextPurchases).toBe(false);
  });

  it('pages statements and offers while retaining the supplier balance', () => {
    const entries = Array.from({ length: 51 }, (_, i) => ({ id: 'entry-' + i }));
    const offers = Array.from({ length: 51 }, (_, i) => ({ id: 'offer-' + i }));
    const get = vi.fn()
      .mockReturnValueOnce(of({ current_balance: 120, entries }))
      .mockReturnValueOnce(of({ current_balance: 120, entries: entries.slice(50) }))
      .mockReturnValueOnce(of(offers)).mockReturnValueOnce(of(offers.slice(50)));
    const component = create(get, permission => permission === 'manage_inventory');
    component.loadStatement();
    expect(component.statement?.entries).toHaveLength(50);
    expect(component.hasNextStatement).toBe(true);
    component.changeStatementPage(1);
    expect(get).toHaveBeenLastCalledWith('/suppliers/supplier-1/statement?skip=50&limit=51&search=', undefined, true);
    expect(component.statement?.current_balance).toBe(120);
    expect(component.statement?.entries).toHaveLength(1);
    component.loadProductOffers();
    expect(component.hasNextOffers).toBe(true);
    component.changeOfferPage(1);
    expect(get).toHaveBeenLastCalledWith('/supplier-product-links/?supplier_id=supplier-1&skip=50&limit=51&search=', undefined, true);
    expect(component.productOffers).toHaveLength(1);
    expect(component.hasNextOffers).toBe(false);
  });

  it('resets pages on search and keeps financial movement types distinct', () => {
    const get = vi.fn().mockReturnValue(of({ current_balance: 0, entries: [] }));
    const component = create(get, permission => permission === 'manage_inventory');
    component.statementPage = 3;
    component.searchStatement(new Event('submit'), '  Cargo QA  ');
    expect(component.statementPage).toBe(0);
    expect(get).toHaveBeenLastCalledWith('/suppliers/supplier-1/statement?skip=0&limit=51&search=Cargo%20QA', undefined, true);
    component.offerPage = 2;
    get.mockReturnValue(of([]));
    component.searchOffers(new Event('submit'), 'SKU QA');
    expect(component.offerPage).toBe(0);
    expect(get).toHaveBeenLastCalledWith('/supplier-product-links/?supplier_id=supplier-1&skip=0&limit=51&search=SKU%20QA', undefined, true);
    expect(['CHARGE','PAYMENT','REFUND','ADJUSTMENT'].map(t => component.entryType(t))).toEqual(['Cargo','Abono','Reembolso','Ajuste']);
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

  it('validates payments and permits correction after a rejected request', () => {
    const get = vi.fn().mockReturnValue(of({ current_balance: 120, entries: [] }));
    const post = vi.fn().mockReturnValueOnce(throwError(() => ({ status: 400, error: { detail: 'Saldo actualizado' } })))
      .mockReturnValueOnce(of({ id: 'payment-1' }));
    const component = create(get, permission => permission === 'manage_inventory', post);
    component.statement = { current_balance: 120, entries: [] };
    component.openPaymentModal();
    component.paymentForm.get('amount')?.setValue(121);
    expect(component.paymentForm.invalid).toBe(true);
    component.paymentForm.get('amount')?.setValue(50);
    component.submitPayment();
    expect(component.showPaymentModal).toBe(true);
    expect(component.paymentError).toBe('Saldo actualizado');
    expect(component.hasPendingPayment).toBe(false);
    component.paymentForm.get('amount')?.setValue(40);
    component.submitPayment();
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1].amount).toBe(40);
    expect(component.showPaymentModal).toBe(false);
    expect(component.hasPendingPayment).toBe(false);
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
