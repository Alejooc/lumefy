import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import Swal from 'sweetalert2';
import { PurchaseReceiptAttempts } from '../../../core/services/purchase-receipt-attempts';
import { describe, expect, it, vi } from 'vitest';

import { InvoiceService } from '../../../core/services/invoice.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PurchaseOrder, PurchaseService } from '../../../core/services/purchase.service';
import { PurchaseViewComponent } from './purchase-view.component';

describe('PurchaseViewComponent route request ordering', () => {
  it('prevents duplicate status confirmations and ignores confirmation after navigation', async () => {
    let confirm!: (value: never) => void;
    const alert = vi.spyOn(Swal, 'fire').mockReturnValue(new Promise(resolve => { confirm = resolve; }) as never);
    const updateStatus = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} },
      { provide: PurchaseService, useValue: { updateStatus } }, { provide: InvoiceService, useValue: {} },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    try {
      const component = TestBed.runInInjectionContext(() => new PurchaseViewComponent());
      component.currentPurchaseId = 'first';
      component.purchase = { id: 'first' } as PurchaseOrder;
      component.updateStatus('CONFIRMED');
      component.updateStatus('CANCELLED');
      expect(alert).toHaveBeenCalledTimes(1);
      component.currentPurchaseId = 'second';
      confirm({ isConfirmed: true } as never);
      await Promise.resolve();
      expect(updateStatus).not.toHaveBeenCalled();
      expect(component.confirmingStatus).toBe(false);
    } finally { alert.mockRestore(); }
  });
  it('formats amounts and dates using the company context', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} },
      { provide: PurchaseService, useValue: {} }, { provide: InvoiceService, useValue: {} },
      { provide: PermissionService, useValue: {} },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP', timezone: 'America/Bogota' } } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PurchaseViewComponent());
    expect(component.formatAmount(45000)).toContain('COP');
    expect(component.formatDate('2026-12-01T02:00:00Z')).toContain('2026');
    expect(component.formatDate('invalid')).toBe('No especificada');
    expect(component.getReturnableQty({ received_qty: 3, returned_qty: 2 })).toBe(1);
  });
  it('submits a supplier return with an idempotency key and updates purchase quantities', async () => {
    const updated = { id: 'purchase-return', items: [{ id: 'line', received_qty: 3, returned_qty: 1 }] } as unknown as PurchaseOrder;
    const returnPurchase = vi.fn(() => of(updated));
    const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true } as never);
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} },
      { provide: PurchaseService, useValue: { returnPurchase } }, { provide: InvoiceService, useValue: {} },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    try {
      const component = TestBed.runInInjectionContext(() => new PurchaseViewComponent());
      component.currentPurchaseId = 'purchase-return';
      component.purchase = { id: 'purchase-return' } as PurchaseOrder;
      component.returnReason = 'Empaque dañado';
      component.returnQuantities = { line: 1 };
      component.confirmReturn();
      await Promise.resolve();
      expect(returnPurchase).toHaveBeenCalledWith('purchase-return', 'Empaque dañado', [
        { item_id: 'line', qty_returned: 1, lot_number: undefined, serial_numbers: undefined }
      ], expect.any(String));
      expect(component.purchase).toBe(updated);
      expect(component.returnMode).toBe(false);
    } finally {
      alert.mockRestore();
    }
  });

  it('retries the stored receipt payload and key after a network failure', () => {
    const attempts = new PurchaseReceiptAttempts();
    const attempt = attempts.start('receipt-test', [{ item_id: 'line', qty_received: 2 }]);
    const receivePurchase = vi.fn().mockReturnValueOnce(throwError(() => ({ status: 0 })))
      .mockReturnValueOnce(of({ id: 'receipt-test' } as PurchaseOrder));
    const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({} as never);
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} },
      { provide: PurchaseService, useValue: { receivePurchase } }, { provide: InvoiceService, useValue: {} },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    try {
      const component = TestBed.runInInjectionContext(() => new PurchaseViewComponent());
      component.currentPurchaseId = 'receipt-test';
      component.retryReceipt('receipt-test');
      expect(component.pendingReceipt).toBe(true);
      component.retryReceipt('receipt-test');
      expect(receivePurchase).toHaveBeenNthCalledWith(1, 'receipt-test', attempt.items, attempt.key);
      expect(receivePurchase).toHaveBeenNthCalledWith(2, 'receipt-test', attempt.items, attempt.key);
      expect(component.pendingReceipt).toBe(false);
    } finally {
      attempts.confirmed('receipt-test');
      alert.mockRestore();
    }
  });
  it('clears the previous purchase and ignores responses from an older route', () => {
    const routeParams = new Subject<ParamMap>();
    const purchaseResponses: Subject<PurchaseOrder>[] = [];
    const purchaseService = {
      getPurchase: vi.fn(() => {
        const response = new Subject<PurchaseOrder>();
        purchaseResponses.push(response);
        return response;
      })
    };

    TestBed.configureTestingModule({
      providers: [
        { provide: ActivatedRoute, useValue: { paramMap: routeParams.asObservable() } },
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: PurchaseService, useValue: purchaseService },
        { provide: InvoiceService, useValue: {} },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
      ]
    });
    const component = TestBed.runInInjectionContext(() => new PurchaseViewComponent());

    component.ngOnInit();
    routeParams.next({ get: () => 'purchase-a' } as unknown as ParamMap);
    purchaseResponses[0].next({ id: 'purchase-a' } as PurchaseOrder);
    component.receiveMode = true;
    component.receiveQuantities = { 'purchase-a-item': 3 };
    routeParams.next({ get: () => 'purchase-b' } as unknown as ParamMap);
    expect(component.purchase).toBeNull();
    expect(component.receiveMode).toBe(false);
    expect(component.receiveQuantities).toEqual({});
    purchaseResponses[1].next({ id: 'purchase-b' } as PurchaseOrder);
    purchaseResponses[0].next({ id: 'purchase-a-stale' } as PurchaseOrder);

    expect(component.purchase?.id).toBe('purchase-b');
    expect(component.loading).toBe(false);
  });
});
