import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../../core/services/permission.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { InventoryService } from '../inventory.service';
import { StockTakeFormComponent } from './stock-take-form.component';

describe('StockTakeFormComponent loading states', () => {
  it('keeps the stock take route available for retry instead of redirecting on load failure', async () => {
    const inventory = { getStockTake: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of({ id: 'take-1', items: [] })) };
    const router = { navigate: vi.fn() };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'take-1' } } } },
      { provide: Router, useValue: router },
      { provide: InventoryService, useValue: inventory },
      { provide: SweetAlertService, useValue: { error: vi.fn() } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new StockTakeFormComponent());
    component.stockTakeId = 'take-1';
    component.loadStockTake('take-1');
    expect(component.loadError).toBeTruthy();
    expect(component.isLoading).toBe(false);
    expect(router.navigate).not.toHaveBeenCalled();

    component.loadStockTake('take-1');
    expect(component.stockTake?.id).toBe('take-1');
    expect(component.loadError).toBe('');
  });

  it('saves edited and cleared counts before applying adjustments', async () => {
    const update = vi.fn().mockReturnValue(of({}));
    const apply = vi.fn().mockReturnValue(of({ id: 'take-1', items: [] }));
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: {} },
      { provide: InventoryService, useValue: { updateStockTakeCounts: update, applyStockTake: apply } },
      { provide: SweetAlertService, useValue: { confirm: () => Promise.resolve({ isConfirmed: true }), success: vi.fn(), error: vi.fn() } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new StockTakeFormComponent());
    component.stockTake = { id: 'take-1', branch_id: 'b', status: 'IN_PROGRESS', created_at: '',
      items: [{ id: 'i', product_id: 'p', system_qty: 1, counted_qty: 2, difference: 1 },
              { id: 'j', product_id: 'q', system_qty: 1, counted_qty: null, difference: 0 }] };
    component.applyAdjustments();
    await Promise.resolve();
    expect(update).toHaveBeenCalledWith('take-1', [{ id: 'i', counted_qty: 2 }, { id: 'j', counted_qty: null }]);
    expect(apply).toHaveBeenCalledWith('take-1');
    expect(update.mock.invocationCallOrder[0]).toBeLessThan(apply.mock.invocationCallOrder[0]);
  });

  it('keeps counts across pages and blocks invalid quantities', async () => {
    const update = vi.fn();
    await TestBed.configureTestingModule({ providers: [
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} },
      { provide: InventoryService, useValue: { updateStockTakeCounts: update } },
      { provide: SweetAlertService, useValue: {} },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new StockTakeFormComponent());
    component.stockTake = { id:'take', branch_id:'b', status:'IN_PROGRESS', created_at:'',
      items:Array.from({length:26},(_,i)=>({id:String(i),product_id:'p',system_qty:10,counted_qty:null,difference:0})) };
    component.changePage(1);
    const item=component.visibleItems[0];
    item.counted_qty=-1;
    component.onCountedChange(item);
    expect(component.invalidCounts).toBe(true);
    expect(component.hasUnsavedChanges()).toBe(true);
    component.saveCounts();
    expect(update).not.toHaveBeenCalled();
    component.changePage(0);
    component.changePage(1);
    expect(component.visibleItems[0].counted_qty).toBe(-1);
  });
});
