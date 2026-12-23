import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { SaleService } from '../../../core/services/sale.service';
import { LogisticsService } from '../logistics.service';
import { PickingComponent } from './picking.component';

describe('PickingComponent loading states', () => {
  it('keeps zero and partial picking open until every physical unit is prepared', async () => {
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'sale-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: {} },
      { provide: LogisticsService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new PickingComponent());
    const item = { product: { product_type: 'PRODUCT' }, quantity: 2, quantity_picked: 0 };
    component.sale = { items: [item] } as never;
    expect([component.preparedUnits, component.requestedUnits, component.missingUnits, component.canFinishPicking]).toEqual([0, 2, 2, false]);
    item.quantity_picked = 1;
    expect([component.preparedUnits, component.missingUnits, component.canFinishPicking]).toEqual([1, 1, false]);
    item.quantity_picked = 2;
    expect([component.preparedUnits, component.missingUnits, component.canFinishPicking]).toEqual([2, 0, true]);
  });

  it('shows a retryable sale-load error and does not leave finishing actionable', async () => {
    const saleService = { getSale: vi.fn().mockReturnValue(throwError(() => new Error('offline'))) };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'sale-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: saleService },
      { provide: LogisticsService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new PickingComponent());
    component.saleId = 'sale-1';
    component.loadSale();
    expect(component.sale).toBeNull();
    expect(component.loadError).toContain('No se pudo cargar');
    expect(component.loading).toBe(false);
  });
});
