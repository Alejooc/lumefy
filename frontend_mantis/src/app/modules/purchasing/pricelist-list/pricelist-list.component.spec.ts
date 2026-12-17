import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PriceListService } from '../../../core/services/pricelist.service';
import { PriceListListComponent } from './pricelist-list.component';

describe('PriceListListComponent loading states', () => {
  it('does not classify a failed price-list request as an empty catalog', () => {
    const service = { getPriceLists: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    TestBed.configureTestingModule({ providers: [
      { provide: PriceListService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PriceListListComponent());
    component.loadPriceLists();
    expect(component.loadError).toBeTruthy();
    component.loadPriceLists();
    expect(component.loadError).toBe('');
    expect(component.priceLists).toEqual([]);
  });
});
