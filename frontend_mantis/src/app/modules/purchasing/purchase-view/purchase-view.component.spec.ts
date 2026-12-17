import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, ParamMap, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import Swal from 'sweetalert2';
import { PurchaseReceiptAttempts } from '../../../core/services/purchase-receipt-attempts';
import { describe, expect, it, vi } from 'vitest';

import { InvoiceService } from '../../../core/services/invoice.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PurchaseOrder, PurchaseService } from '../../../core/services/purchase.service';
import { PurchaseViewComponent } from './purchase-view.component';

describe('PurchaseViewComponent route request ordering', () => {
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
