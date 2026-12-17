import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { InventoryService } from '../inventory.service';
import { InventoryHistoryComponent } from './inventory-history.component';

describe('InventoryHistoryComponent loading states', () => {
  it('distinguishes a failed history request from a real empty history and retries', async () => {
    const service = { getMovements: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'product-1' }, queryParamMap: { get: () => null } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: InventoryService, useValue: service }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new InventoryHistoryComponent());
    component.ngOnInit();
    expect(component.loadError).toBeTruthy();
    expect(component.movements).toEqual([]);
    component.loadHistory();
    expect(component.loadError).toBe('');
    expect(component.movements).toEqual([]);
    expect(service.getMovements).toHaveBeenCalledTimes(2);
  });
});
