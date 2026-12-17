import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { InventoryService } from '../inventory.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { InventoryMovementComponent } from './inventory-movement.component';

describe('InventoryMovementComponent catalog loading states', () => {
  it('requires products and branches to load successfully before allowing a movement', async () => {
    const products = [{ id: 'product-1', name: 'Producto' }];
    const branches = [{ id: 'branch-1', name: 'Sucursal' }];
    const api = { get: vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of(products))
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of(branches)) };
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api },
      { provide: InventoryService, useValue: {} },
      { provide: SweetAlertService, useValue: { error: vi.fn() } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new InventoryMovementComponent());
    component.loadProducts('café');
    expect(component.productLoadError).toBeTruthy();
    expect(component.productsLoaded).toBe(false);
    component.loadProducts();
    expect(api.get).toHaveBeenLastCalledWith('/products', expect.anything());
    expect(component.products).toEqual(products);
    expect(component.productsLoaded).toBe(true);

    component.loadBranches();
    expect(component.branchLoadError).toBeTruthy();
    component.loadBranches();
    expect(component.branches).toEqual(branches);
    expect(component.branchesLoaded).toBe(true);
    expect(component.movementForm.get('branch_id')?.value).toBe('branch-1');
  });
});
