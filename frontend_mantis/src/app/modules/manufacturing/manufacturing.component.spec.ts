import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../core/services/api.service';
import { BranchService } from '../../core/services/branch.service';
import { ManufacturingService } from '../../core/services/manufacturing.service';
import { ProductService } from '../../core/services/product.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { ManufacturingComponent } from './manufacturing.component';

describe('ManufacturingComponent loading states', () => {
  it('loads independent resources and keeps successful lists visible when another request fails', async () => {
    const products = [{ id: 'p1', name: 'Producto' }];
    const productApi = { getProducts: vi.fn().mockReturnValue(of(products)) };
    const branchApi = { getBranches: vi.fn().mockReturnValue(of([])) };
    const manufacturing = {
      listBoms: vi.fn().mockReturnValue(throwError(() => new Error('offline'))),
      listOrders: vi.fn().mockReturnValue(of([]))
    };
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([])) } },
      { provide: ProductService, useValue: productApi },
      { provide: BranchService, useValue: branchApi },
      { provide: ManufacturingService, useValue: manufacturing },
      { provide: SweetAlertService, useValue: {} }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ManufacturingComponent());
    component.load();

    component.warehouses = [
      { id: 'w1', branch_id: 'b1', name: 'Uno', code: '1', is_default: true },
      { id: 'w2', branch_id: 'b2', name: 'Dos', code: '2', is_default: false }
    ];
    component.selectBranch('b1');
    component.order.warehouse_id = 'w1';
    expect(component.branchWarehouses.map(w => w.id)).toEqual(['w1']);
    component.selectBranch('b2');
    expect(component.order.warehouse_id).toBe('');
    expect(component.branchWarehouses.map(w => w.id)).toEqual(['w2']);
    component.products = [
      { id: 'finished', variants: [{ id: 'vf', name: 'Rojo' }] },
      { id: 'component', variants: [{ id: 'vc', name: 'Azul' }] }
    ] as typeof component.products;
    component.selectFinishedProduct('finished');
    component.selectComponent(0, 'component');
    expect(component.validBom).toBe(false);
    component.bom.variant_id = 'vf';
    component.bom.lines[0].variant_id = 'vc';
    expect(component.validBom).toBe(true);
    component.selectComponent(0, 'finished');
    expect(component.bom.lines[0].variant_id).toBe('');
    expect(component.validBom).toBe(false);
    component.products = products as typeof component.products;
    expect(component.products).toEqual(products);
    expect(component.loaded.products).toBe(true);
    expect(component.loaded.branches).toBe(true);
    expect(component.loaded.orders).toBe(true);
    expect(component.orders).toEqual([]);
    expect(component.loadErrors.boms).toContain('listas de materiales');
    expect(component.loaded.boms).toBe(false);
    expect(component.loading.boms).toBe(false);
  });

  it('retries a failed resource and only then marks a successful empty result as empty', async () => {
    const manufacturing = {
      listBoms: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])),
      listOrders: vi.fn().mockReturnValue(of([]))
    };
    await TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
      { provide: ManufacturingService, useValue: manufacturing },
      { provide: SweetAlertService, useValue: {} }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ManufacturingComponent());
    component.loadBoms();
    expect(component.loadErrors.boms).toBeTruthy();
    expect(component.loaded.boms).toBe(false);

    component.loadBoms();
    expect(component.loadErrors.boms).toBeUndefined();
    expect(component.loaded.boms).toBe(true);
    expect(component.boms).toEqual([]);
  });
});
