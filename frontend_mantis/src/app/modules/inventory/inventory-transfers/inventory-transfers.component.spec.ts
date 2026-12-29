import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import Swal from 'sweetalert2';

import { ApiService } from '../../../core/services/api.service';
import { PermissionService } from '../../../core/services/permission.service';
import { InventoryService } from '../inventory.service';
import { InventoryTransfersComponent } from './inventory-transfers.component';

describe('InventoryTransfersComponent labels', () => {
  it('protects a draft when navigating away and permits leaving after confirmation', async () => {
    TestBed.configureTestingModule({ providers: [
      { provide: InventoryService, useValue: {} }, { provide: ApiService, useValue: {} },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] });
    const component = TestBed.runInInjectionContext(() => new InventoryTransfersComponent());
    const confirmation = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: false } as never);
    try {
      expect(await component.canDeactivate()).toBe(true);
      component.quantity = 2;
      expect(await component.canDeactivate()).toBe(false);
      confirmation.mockResolvedValueOnce({ isConfirmed: true } as never);
      expect(await component.canDeactivate()).toBe(true);
      component.saving = true;
      expect(await component.canDeactivate()).toBe(false);
    } finally { confirmation.mockRestore(); }
  });
  it('blocks a repeated receipt until the transfer has been reloaded and reviewed', async () => {
    const line = { id: 'line-1', quantity: 4, received_quantity: 1 };
    const transfer = { id: 'transfer-1', code: 'TR-1', lines: [line] };
    const inventory = {
      receiveTransfer: vi.fn(() => throwError(() => ({ status: 0 }))),
      getTransfers: vi.fn(() => of([transfer]))
    };
    TestBed.configureTestingModule({ providers: [
      { provide: InventoryService, useValue: inventory }, { provide: ApiService, useValue: {} },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] });
    const component = TestBed.runInInjectionContext(() => new InventoryTransfersComponent());
    component.receiveQty['line-1'] = 2;
    await component.runAction('receive', transfer as never, line as never);
    expect(component.receiptReviewReady).toBe(true);
    expect(component.transferBusy('transfer-1')).toBe(true);
    await component.runAction('receive', transfer as never, line as never);
    expect(inventory.receiveTransfer).toHaveBeenCalledTimes(1);
    component.acknowledgeReceipts();
    expect(component.transferBusy('transfer-1')).toBe(false);
    expect(component.receiveQty['line-1']).toBeUndefined();
  });
  it('shows branch, warehouse, product and variant names instead of internal IDs', async () => {
    const transfer = {
      id: 'transfer-id', code: 'TR-0001', source_branch_id: 'branch-a', source_warehouse_id: 'warehouse-a',
      destination_branch_id: 'branch-b', destination_warehouse_id: 'warehouse-b', status: 'in_transit', created_at: '2026-10-07',
      source_branch_name: 'Norte', source_warehouse_name: 'Bodega principal',
      destination_branch_name: 'Sur', destination_warehouse_name: 'Bodega secundaria',
      lines: [{ id: 'line-id', product_id: 'product-id', variant_id: 'variant-id', product_name: 'Café', variant_name: 'Molido 500 g', quantity: 4, received_quantity: 1, unit_cost: 2 }]
    };
    const inventory = { getTransfers: vi.fn().mockReturnValue(of([transfer])) };
    const api = { get: vi.fn().mockImplementation((path: string) => of(path === '/branches' ? [] : [])) };

    await TestBed.configureTestingModule({
      imports: [InventoryTransfersComponent],
      providers: [
        provideRouter([]),
        { provide: InventoryService, useValue: inventory },
        { provide: ApiService, useValue: api },
        { provide: PermissionService, useValue: { hasPermission: () => false } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(InventoryTransfersComponent);
    fixture.detectChanges();
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Bodega principal · Norte → Bodega secundaria · Sur');
    expect(text).toContain('Café · Molido 500 g · 1/4 recibidas');
    expect(text).toContain('En tránsito');
    expect(text).not.toContain('warehouse-a');
    expect(text).not.toContain('product-id');
    expect(text).not.toContain('in_transit');
  });

  it('prevents duplicate transfer actions while a request is still in flight', async () => {
    const action = new Subject<unknown>();
    const inventory = {
      dispatchTransfer: vi.fn(() => action),
      getTransfers: vi.fn(() => of([]))
    };
    await TestBed.configureTestingModule({ providers: [
      { provide: InventoryService, useValue: inventory },
      { provide: ApiService, useValue: { get: vi.fn(() => of([])) } },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new InventoryTransfersComponent());
    const transfer = { id: 'transfer-1', status: 'draft' } as never;
    const confirmation = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true } as never);
    try {
      confirmation.mockResolvedValueOnce({ isConfirmed: false } as never);
      await component.runAction('dispatch', transfer);
      expect(inventory.dispatchTransfer).not.toHaveBeenCalled();
      const first = component.runAction('dispatch', transfer);
      await component.runAction('cancel', transfer);
      await first;
      expect(confirmation).toHaveBeenCalledTimes(2);
      expect(inventory.dispatchTransfer).toHaveBeenCalledTimes(1);
      expect(component.transferBusy('transfer-1')).toBe(true);
      action.next({});
      expect(component.transferBusy('transfer-1')).toBe(false);
    } finally { confirmation.mockRestore(); }
  });

  it('invalidates stock from the old branch when the source branch changes', async () => {
    const staleStock = new Subject<never>();
    const inventory = { getInventory: vi.fn(() => staleStock) };
    await TestBed.configureTestingModule({ providers: [
      { provide: InventoryService, useValue: inventory },
      { provide: ApiService, useValue: { get: vi.fn(() => of([])) } },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new InventoryTransfersComponent());
    component.sourceWarehouseId = 'warehouse-old';
    component.loadStock();
    component.sourceChanged();
    staleStock.error(new Error('late response'));

    expect(component.stock).toEqual([]);
    expect(component.loaded.stock).toBe(false);
    expect(component.loadErrors.stock).toBeUndefined();
  });

  it('rejects invalid receipts and clears the quantity only after a successful receipt', async () => {
    const response = new Subject<unknown>();
    const inventory = { receiveTransfer: vi.fn(() => response), getTransfers: vi.fn(() => of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: InventoryService, useValue: inventory },
      { provide: ApiService, useValue: { get: vi.fn(() => of([])) } },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new InventoryTransfersComponent());
    const transfer = { id: 'transfer-1' } as never;
    const line = { id: 'line-1', quantity: 4, received_quantity: 1 } as never;
    for (const quantity of [-1, 0, 4, NaN]) {
      component.receiveQty['line-1'] = quantity;
      await component.runAction('receive', transfer, line);
    }
    expect(inventory.receiveTransfer).not.toHaveBeenCalled();
    component.receiveQty['line-1'] = 2;
    await component.runAction('receive', transfer, line);
    expect(inventory.receiveTransfer).toHaveBeenCalledWith('transfer-1', [{ line_id: 'line-1', quantity: 2 }]);
    response.next({});
    expect(component.receiveQty['line-1']).toBeUndefined();
  });

  it('pages and ignores obsolete transfer search responses', async () => {
    const first = new Subject<never[]>();
    const second = new Subject<never[]>();
    const inventory = { getTransfers: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second).mockReturnValue(of([{ id: 'last' }])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: InventoryService, useValue: inventory },
      { provide: ApiService, useValue: { get: vi.fn(() => of([])) } },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new InventoryTransfersComponent());
    component.refreshTransfers();
    component.search = 'QA';
    component.searchTransfers();
    first.error(new Error('obsolete'));
    expect(component.loadErrors.transfers).toBeUndefined();
    second.next(Array.from({ length: 26 }, (_, i) => ({ id: String(i) })) as never[]);
    expect(component.transfers).toHaveLength(25);
    expect(component.hasNext).toBe(true);
    component.changePage(1);
    expect(inventory.getTransfers).toHaveBeenLastCalledWith(undefined, 'QA', 25, 26);
  });
});
