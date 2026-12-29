import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { InventoryService } from '../inventory.service';
import { InventoryHistoryComponent } from './inventory-history.component';

describe('InventoryHistoryComponent', () => {
  it('pages, filters and ignores stale results after changing the filter', async () => {
    const stale = new Subject<never[]>();
    const inventory = { getMovements: vi.fn().mockReturnValueOnce(stale)
      .mockReturnValueOnce(of(Array.from({ length: 26 }, (_, i) => ({ id: String(i), type: 'IN' }))))
      .mockReturnValue(of([])) };
    await TestBed.configureTestingModule({ imports: [InventoryHistoryComponent], providers: [
      provideRouter([]), { provide: InventoryService, useValue: inventory },
      { provide: ActivatedRoute, useValue: { snapshot: {
        paramMap: convertToParamMap({ productId: 'product-qa' }),
        queryParamMap: convertToParamMap({ branchId: 'branch-qa' })
      } } }
    ] }).compileComponents();
    const fixture = TestBed.createComponent(InventoryHistoryComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.type = 'IN';
    component.filterChanged();
    stale.error(new Error('obsolete'));
    expect(component.loadError).toBe('');
    expect(component.movements).toHaveLength(25);
    expect(component.hasNext).toBe(true);
    component.changePage(1);
    expect(inventory.getMovements).toHaveBeenLastCalledWith('product-qa', 'branch-qa', 25, 26, 'IN');
  });
});
