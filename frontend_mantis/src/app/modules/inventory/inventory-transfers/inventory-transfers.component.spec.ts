import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { PermissionService } from '../../../core/services/permission.service';
import { InventoryService } from '../inventory.service';
import { InventoryTransfersComponent } from './inventory-transfers.component';

describe('InventoryTransfersComponent labels', () => {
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
    component.runAction('dispatch', transfer);
    component.runAction('dispatch', transfer);

    expect(inventory.dispatchTransfer).toHaveBeenCalledTimes(1);
    expect(component.busyActions['transfer-1:dispatch:']).toBe(true);
    action.next({});
    expect(component.busyActions['transfer-1:dispatch:']).toBe(false);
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
});
