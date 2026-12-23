import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../core/services/api.service';
import { BranchService } from '../../core/services/branch.service';
import { ManufacturingService } from '../../core/services/manufacturing.service';
import { ProductService } from '../../core/services/product.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { ManufacturingComponent } from './manufacturing.component';
import { InventoryItem } from '../inventory/inventory.service';

describe('ManufacturingComponent loading states', () => {
  it('shows exact component requirements, available stock, reservations and shortages before confirmation', async () => {
    const inventory = vi.fn((_: string, params: { get: (key: string) => string | null }) => of([
      { id: 'stock', product_id: params.get('product_id') || '', variant_id: null, quantity: params.get('product_id') === 'bolt' ? 4 : 5,
        reserved_quantity: params.get('product_id') === 'bolt' ? 1 : 0 } as InventoryItem
    ]));
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: { get: inventory } },
      { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
      { provide: ManufacturingService, useValue: { listBoms: vi.fn().mockReturnValue(of([])), listOrders: vi.fn().mockReturnValue(of([])) } },
      { provide: SweetAlertService, useValue: {} }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ManufacturingComponent());
    component.products = [
      { id: 'bolt', name: 'Perno corto', sku: 'PER-1' },
      { id: 'nut', name: 'Perno corto', sku: 'PER-2' }
    ] as typeof component.products;
    component.boms = [{ id: 'bom', product_id: 'finished', quantity: 2, lines: [
      { component_id: 'bolt', quantity: 4 }, { component_id: 'nut', quantity: 2 }
    ] }];
    component.order = { bom_id: 'bom', branch_id: 'branch', warehouse_id: 'warehouse', quantity: 3 };

    component.refreshAvailability();

    expect(component.availabilityRows).toEqual([
      expect.objectContaining({ name: 'Perno corto', sku: 'PER-1', required: 6, available: 3, missing: 3 }),
      expect.objectContaining({ name: 'Perno corto', sku: 'PER-2', required: 3, available: 5, missing: 0 })
    ]);
    expect(component.hasAvailabilityShortage).toBe(true);
    expect(component.needsWarehouseSelection).toBe(false);
    expect(inventory).toHaveBeenCalledTimes(2);
  });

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

  it('rejects non-finite BOM and order quantities before sending requests', async () => {
    const manufacturing = { listBoms: vi.fn().mockReturnValue(of([])), listOrders: vi.fn().mockReturnValue(of([])),
      createBom: vi.fn(), createOrder: vi.fn() };
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([])) } },
      { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
      { provide: ManufacturingService, useValue: manufacturing },
      { provide: SweetAlertService, useValue: { success: vi.fn(), error: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new ManufacturingComponent());
    component.products = [{ id: 'finished', name: 'Terminado', variants: [] }, { id: 'part', name: 'Insumo', variants: [] }] as typeof component.products;
    component.bom.product_id = 'finished';
    component.bom.lines[0].component_id = 'part';
    component.bom.quantity = Number.NaN;
    expect(component.validBom).toBe(false);
    component.bom.quantity = 1;
    component.bom.lines[0].quantity = Number.POSITIVE_INFINITY;
    expect(component.validBom).toBe(false);
    component.createBom();
    component.order = { bom_id: 'bom', branch_id: 'branch', warehouse_id: '', quantity: Number.POSITIVE_INFINITY };
    expect(component.validOrderQuantity).toBe(false);
    component.createOrder();
    expect(manufacturing.createBom).not.toHaveBeenCalled();
    expect(manufacturing.createOrder).not.toHaveBeenCalled();
  });

  it('sends one transition while a manufacturing order action is pending', async () => {
    const response = new Subject<{ id: string; status: 'CONFIRMED' }>();
    const manufacturing = { listBoms: vi.fn().mockReturnValue(of([])), listOrders: vi.fn().mockReturnValue(of([])),
      confirmOrder: vi.fn().mockReturnValue(response) };
    const success = vi.fn();
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([])) } },
      { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
      { provide: ManufacturingService, useValue: manufacturing },
      { provide: SweetAlertService, useValue: { success, error: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new ManufacturingComponent());
    const order = { id: 'order-1', status: 'DRAFT' } as { id: string; status: string };
    component.confirm(order as never);
    component.confirm(order as never);
    expect(manufacturing.confirmOrder).toHaveBeenCalledTimes(1);
    expect(component.isPending('order-1')).toBe(true);
    response.next({ id: 'order-1', status: 'CONFIRMED' });
    response.complete();
    expect(component.isPending('order-1')).toBe(false);
    expect(order.status).toBe('CONFIRMED');
    expect(success).toHaveBeenCalledOnce();
  });
});
