import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { ExportService } from '../../../core/services/export.service';
import { PermissionService } from '../../../core/services/permission.service';
import { InventoryItem, InventoryService, InventoryValuation, ReplenishmentSuggestion } from '../inventory.service';
import { InventoryModule } from '../inventory.module';
import { InventoryListComponent } from './inventory-list.component';
import { availableInventoryQuantity, inventoryStockBadgeClass } from './inventory-stock.utils';

describe('inventory availability indicator', () => {
  it('uses available rather than physical stock for its warning threshold', () => {
    const item = { quantity: 100, reserved_quantity: 95 };

    expect(availableInventoryQuantity(item)).toBe(5);
    expect(inventoryStockBadgeClass(item)).toBe('bg-warning text-dark');
  });

  it('marks fully reserved stock as unavailable', () => {
    const item = { quantity: 8, reserved_quantity: 8 };

    expect(availableInventoryQuantity(item)).toBe(0);
    expect(inventoryStockBadgeClass(item)).toBe('bg-danger');
  });

  it('marks healthy available stock green', () => {
    expect(inventoryStockBadgeClass({ quantity: 20, reserved_quantity: 3 })).toBe('bg-success');
  });

  it('clamps inconsistent negative availability to zero', () => {
    expect(availableInventoryQuantity({ quantity: 3, reserved_quantity: 5 })).toBe(0);
  });
});

describe('InventoryListComponent filter request ordering', () => {
  it('keeps stock, valuation, and replenishment from the newest filters only', async () => {
    const inventoryResponses: Subject<InventoryItem[]>[] = [];
    const valuationResponses: Subject<InventoryValuation>[] = [];
    const replenishmentResponses: Subject<ReplenishmentSuggestion[]>[] = [];
    const inventoryService = {
      getInventory: vi.fn(() => { const result = new Subject<InventoryItem[]>(); inventoryResponses.push(result); return result; }),
      getValuation: vi.fn(() => { const result = new Subject<InventoryValuation>(); valuationResponses.push(result); return result; }),
      getReplenishmentSuggestions: vi.fn(() => { const result = new Subject<ReplenishmentSuggestion[]>(); replenishmentResponses.push(result); return result; })
    };

    await TestBed.configureTestingModule({
      imports: [InventoryModule],
      providers: [
        { provide: InventoryService, useValue: inventoryService },
        { provide: ApiService, useValue: {} },
        { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: () => undefined } },
        { provide: ExportService, useValue: {} },
        { provide: PermissionService, useValue: { hasPermission: () => false } }
      ]
    }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new InventoryListComponent());

    component.selectedBranchId = 'branch-a';
    component.loadInventory();
    component.selectedBranchId = 'branch-b';
    component.loadInventory();

    expect(inventoryService.getInventory).toHaveBeenNthCalledWith(1, 'branch-a', undefined, undefined, true, '', 0, 51);
    expect(inventoryService.getInventory).toHaveBeenNthCalledWith(2, 'branch-b', undefined, undefined, true, '', 0, 51);

    const currentItem = { id: 'branch-b-item' } as InventoryItem;
    const staleItem = { id: 'branch-a-item' } as InventoryItem;
    inventoryResponses[1].next([currentItem]);
    valuationResponses[1].next({ total_value: 200 } as InventoryValuation);
    replenishmentResponses[1].next([{ product_id: 'branch-b-product' } as ReplenishmentSuggestion]);
    inventoryResponses[0].next([staleItem]);
    valuationResponses[0].next({ total_value: 100 } as InventoryValuation);
    replenishmentResponses[0].next([{ product_id: 'branch-a-product' } as ReplenishmentSuggestion]);

    expect(component.inventoryItems).toEqual([currentItem]);
    expect(component.valuation?.total_value).toBe(200);
    expect(component.replenishmentSuggestions).toHaveLength(1);
    expect(component.replenishmentSuggestions[0].product_id).toBe('branch-b-product');
    expect(component.isLoading).toBe(false);
    component.searchInventory('SKU-51');
    component.loadInventory(false);
    expect(inventoryService.getInventory).toHaveBeenLastCalledWith('branch-b', undefined, undefined, true, 'SKU-51', 0, 51);
    inventoryResponses[2].next(Array.from({ length: 51 }, (_, index) => ({ id: String(index) } as InventoryItem)));
    expect(component.list.rows).toHaveLength(50);
    expect(component.list.hasNext).toBe(true);
    component.changeInventoryPage(1);
    expect(inventoryService.getInventory).toHaveBeenLastCalledWith('branch-b', undefined, undefined, true, 'SKU-51', 50, 51);
    component.ngOnDestroy();
  });
});
