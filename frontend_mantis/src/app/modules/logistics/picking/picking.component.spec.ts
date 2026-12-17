import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { SaleService } from '../../../core/services/sale.service';
import { LogisticsService } from '../logistics.service';
import { PickingComponent } from './picking.component';

describe('PickingComponent loading states', () => {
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
