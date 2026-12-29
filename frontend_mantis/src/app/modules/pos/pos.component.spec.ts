import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../core/services/auth.service';
import { BranchService } from '../../core/services/branch.service';
import { PermissionService } from '../../core/services/permission.service';
import { PosService } from '../../core/services/pos.service';
import { ClientService } from '../clients/client.service';
import { PosComponent } from './pos.component';

describe('POS modal accessibility', () => {
  it('traps Tab and closes daily-close and cash-session dialogs on Escape', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: PosService, useValue: {} },
      { provide: AuthService, useValue: { currentUserValue: null } },
      { provide: PermissionService, useValue: {} },
      { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PosComponent());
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
      component.onDailyCloseKeydown(keydown('Tab', true));
      expect(document.activeElement).toBe(last);
      last.focus();
      component.onDailyCloseKeydown(keydown('Tab'));
      expect(document.activeElement).toBe(first);
      component.showDailyCloseModal = true;
      component.onDailyCloseKeydown(keydown('Escape'));
      expect(component.showDailyCloseModal).toBe(false);
      first.focus();
      component.showSessionsModal = true;
      component.onSessionsModalKeydown(keydown('Tab', true));
      expect(document.activeElement).toBe(last);
      last.focus();
      component.onSessionsModalKeydown(keydown('Tab'));
      expect(document.activeElement).toBe(first);
      component.onSessionsModalKeydown(keydown('Escape'));
      expect(component.showSessionsModal).toBe(false);
    } finally {
      dialog.remove();
    }
  });

  it('restores focus to the daily-close trigger if its stored reference is unavailable', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: PosService, useValue: {} },
      { provide: AuthService, useValue: { currentUserValue: null } },
      { provide: PermissionService, useValue: {} },
      { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PosComponent());
    const trigger = document.createElement('button');
    trigger.setAttribute('aria-label', 'Ver cierre del día');
    document.body.append(trigger);
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      callback(0);
      return 1;
    });
    try {
      component.closeDailyClose();
      expect(document.activeElement).toBe(trigger);
    } finally {
      frame.mockRestore();
      trigger.remove();
    }
  });
});

describe('PosComponent mixed checkout', () => {
  it('scans barcode without case sensitivity and increments the existing cart line', async () => {
    await TestBed.configureTestingModule({ providers: [
      { provide: PosService, useValue: {} },
      { provide: AuthService, useValue: { currentUserValue: null } },
      { provide: PermissionService, useValue: { hasPermission: () => true, hasAnyPermission: () => true } },
      { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new PosComponent());
    component.currentSession = { id: 'session-1' } as never;
    component.configReady = true;
    component.sessionVerified = true;
    component.productsReady = true;
    component.products = [{ id: 'product-1', name: 'Producto escaneable', barcode: 'POS-AbC123',
      sku: 'SKU-1', price: 25, stock: 5, variants: [] }] as never;
    component.searchQuery = 'pos-abc123';
    component.filterProducts();
    expect(component.cart).toHaveLength(0);
    component.scanProductCode({ preventDefault: vi.fn(), target: { value: 'pos-abc123' } } as unknown as KeyboardEvent);
    expect(component.cart).toHaveLength(1);
    expect(component.cart[0].quantity).toBe(1);
    expect(component.searchQuery).toBe('');
    component.searchQuery = 'POS-ABC123';
    component.filterProducts();
    component.scanProductCode({ preventDefault: vi.fn(), target: { value: 'POS-ABC123' } } as unknown as KeyboardEvent);
    expect(component.cart).toHaveLength(1);
    expect(component.cart[0].quantity).toBe(2);
  });

  it('sends a balanced cash/card split and cash tender under one idempotent checkout', async () => {
    const response = new Subject<{ success: boolean; sale_id: string; total: number; change: number }>();
    const posService = { checkout: vi.fn(() => response) };
    await TestBed.configureTestingModule({ providers: [
      { provide: PosService, useValue: posService },
      { provide: AuthService, useValue: { currentUserValue: null } },
      { provide: PermissionService, useValue: { hasPermission: () => true, hasAnyPermission: () => true } },
      { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new PosComponent());
    Object.defineProperty(component, 'checkoutIdempotencyKey', { value: 'checkout-key', writable: true });
    component.currentSession = { id: 'session-1' } as never;
    component.configReady = true;
    component.sessionVerified = true;
    component.productsReady = true;
    component.currentBranchId = 'branch-1';
    component.cart = [{ product_id: 'product-1', quantity: 1, price: 100, discount: 0 }];
    component.openCheckout();
    component.closeCheckout();
    component.openCheckout();
    component.paymentMethod = 'MIXED';
    component.amountPaid = 100;
    component.mixedCashAmount = 30;
    component.mixedCashReceived = 40;

    component.processPayment();

    expect(posService.checkout).toHaveBeenCalledWith(expect.objectContaining({
      idempotency_key: 'checkout-key',
      payment_method: 'MIXED',
      amount_paid: 100,
      cash_received: 40,
      payment_splits: [{ method: 'CASH', amount: 30 }, { method: 'CARD', amount: 70 }]
    }));
    expect(component.isProcessingPayment).toBe(true);
  });

  it('blocks checkout until the selected branch session is verified and ignores stale responses', async () => {
    const first = new Subject<null>();
    const second = new Subject<null>();
    const firstProducts = new Subject<never[]>();
    const secondProducts = new Subject<never[]>();
    const posService = {
      getCurrentSession: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second),
      getProducts: vi.fn().mockReturnValueOnce(firstProducts).mockReturnValueOnce(secondProducts),
      checkout: vi.fn()
    };
    await TestBed.configureTestingModule({ providers: [
      { provide: PosService, useValue: posService },
      { provide: AuthService, useValue: { currentUserValue: null } },
      { provide: PermissionService, useValue: {} },
      { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new PosComponent());
    component.configReady = true;
    component.currentBranchId = 'first';
    component.loadCurrentSession();
    component.loadProducts();
    component.currentBranchId = 'second';
    component.loadCurrentSession();
    component.loadProducts();
    first.next(null);
    firstProducts.next([]);
    expect(component.sessionVerified).toBe(false);
    expect(component.productsReady).toBe(false);
    second.error(new Error('offline'));
    secondProducts.error(new Error('offline'));
    expect(component.sessionLoadError).toBeTruthy();
    expect(component.productsLoadError).toBeTruthy();
    component.currentSession = { id: 'stale' } as never;
    component.processPayment();
    expect(posService.checkout).not.toHaveBeenCalled();
  });

  it('adds scanned variant SKUs as separate cart lines with variant price and stock', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: PosService, useValue: {} },
      { provide: AuthService, useValue: { currentUserValue: null } },
      { provide: PermissionService, useValue: {} },
      { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PosComponent());
    component.configReady = true;
    component.sessionVerified = true;
    component.productsReady = true;
    component.currentSession = { id: 'session' } as never;
    const product = { id: 'base', name: 'Camisa', price: 100, stock: 5, variants: [
      { id: 'small', name: 'Talla S', sku: 'CAM-S', price: 110, stock: 2 },
      { id: 'large', name: 'Talla L', sku: 'CAM-L', price: 120, stock: 3 }
    ] };
    component.products = [product];
    component.searchQuery = 'cam-s';
    component.filterProducts();
    component.scanProductCode({ preventDefault: vi.fn(), target: { value: 'cam-s' } } as unknown as KeyboardEvent);
    component.searchQuery = 'cam-l';
    component.filterProducts();
    component.scanProductCode({ preventDefault: vi.fn(), target: { value: 'cam-l' } } as unknown as KeyboardEvent);
    expect(component.cart).toHaveLength(2);
    expect(component.cart.map(item => [item.variant_id, item.price, item._tempProduct?.name])).toEqual([
      ['small', 110, 'Camisa · Talla S'], ['large', 120, 'Camisa · Talla L']
    ]);
    expect(component.total).toBe(230);
    component.scanProductCode({ preventDefault: vi.fn(), target: { value: 'cam-s' } } as unknown as KeyboardEvent);
    expect(component.cart[0].quantity).toBe(2);
    expect(component.total).toBe(340);
  });
});
