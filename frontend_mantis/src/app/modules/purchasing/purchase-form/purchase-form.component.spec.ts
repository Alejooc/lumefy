import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BranchService } from '../../../core/services/branch.service';
import { PriceListService } from '../../../core/services/pricelist.service';
import { ProductService } from '../../../core/services/product.service';
import { PurchaseService } from '../../../core/services/purchase.service';
import { SupplierService } from '../../../core/services/supplier.service';
import { AuthService } from '../../../core/services/auth.service';
import { PurchaseFormComponent } from './purchase-form.component';
import Swal from 'sweetalert2';

describe('PurchaseFormComponent catalog readiness', () => {
  it('blocks saving after required catalogs fail, then enables the form after retry', () => {
    const suppliers = { getSuppliers: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([{ id: 's1', name: 'Proveedor' }])) };
    const products = { getProducts: vi.fn().mockReturnValueOnce(of([])).mockReturnValueOnce(of([{ id: 'p1', name: 'Producto' }])) };
    const branches = { getBranches: vi.fn().mockReturnValueOnce(of([{ id: 'b1', name: 'Sucursal' }])).mockReturnValueOnce(of([{ id: 'b1', name: 'Sucursal' }])) };
    const priceLists = { getPriceLists: vi.fn().mockReturnValue(of([])) };
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: suppliers },
      { provide: ProductService, useValue: products },
      { provide: BranchService, useValue: branches },
      { provide: PriceListService, useValue: priceLists },
      { provide: PurchaseService, useValue: {} },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] });

    const component = TestBed.runInInjectionContext(() => new PurchaseFormComponent());
    expect(component.currencyCode).toBe('COP');
    component.loadDependencies();
    expect(component.loading).toBe(false);
    expect(component.catalogsReady).toBe(false);
    expect(component.catalogLoadErrors).toContain('No se pudieron cargar los proveedores.');
    component.onSubmit();
    expect(component.error).toContain('No se puede guardar');

    component.loadDependencies();
    expect(component.catalogsReady).toBe(true);
    expect(component.error).toBe('');
    expect(component.products).toHaveLength(1);
  });

  it('applies line discounts to the persisted net unit cost and keeps the draft after a failed save', () => {
    const createPurchase = vi.fn()
      .mockReturnValueOnce(throwError(() => ({ error: { detail: 'Temporal' } })))
      .mockReturnValueOnce(of({ id: 'purchase-1' }));
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: { getSuppliers: vi.fn().mockReturnValue(of([{ id: 's1', name: 'Proveedor' }])) } },
      { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([{ id: 'b1', name: 'Sucursal' }])) } },
      { provide: PriceListService, useValue: { getPriceLists: vi.fn().mockReturnValue(of([])) } },
      { provide: PurchaseService, useValue: { createPurchase } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PurchaseFormComponent());
    component.loadDependencies();
    component.purchaseForm.patchValue({ supplier_id: 's1', branch_id: 'b1' });
    component.addItem();
    component.items.at(0).patchValue({ product_id: 'p1', quantity: 2, unit_cost: 10, discount: 4 });
    const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({} as never);
    try {
      component.onSubmit();
      expect(createPurchase).toHaveBeenNthCalledWith(1, expect.objectContaining({
        items: [expect.objectContaining({ product_id: 'p1', quantity: 2, unit_cost: 8 })]
      }));
      expect(component.items.at(0).get('discount')?.value).toBe(4);
      expect(component.loading).toBe(false);
      component.onSubmit();
      expect(createPurchase).toHaveBeenCalledTimes(2);
      expect(component.items.at(0).get('product_id')?.value).toBe('p1');
    } finally {
      alert.mockRestore();
    }
  });

  it('blocks discounts that exceed the line amount', () => {
    const createPurchase = vi.fn();
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: { getSuppliers: vi.fn().mockReturnValue(of([])) } },
      { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([{ id: 'b1', name: 'Sucursal' }])) } },
      { provide: PriceListService, useValue: { getPriceLists: vi.fn().mockReturnValue(of([])) } },
      { provide: PurchaseService, useValue: { createPurchase } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PurchaseFormComponent());
    component.loadDependencies();
    component.purchaseForm.patchValue({ supplier_id: 's1', branch_id: 'b1' });
    component.addItem();
    component.items.at(0).patchValue({ product_id: 'p1', quantity: 1, unit_cost: 10, discount: 11 });
    component.onSubmit();
    expect(createPurchase).not.toHaveBeenCalled();
    expect(component.error).toContain('descuento no puede superar');
  });
});
