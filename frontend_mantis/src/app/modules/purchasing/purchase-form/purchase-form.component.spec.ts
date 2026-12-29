import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BranchService } from '../../../core/services/branch.service';
import { PriceListService } from '../../../core/services/pricelist.service';
import { ProductService } from '../../../core/services/product.service';
import { PurchaseService } from '../../../core/services/purchase.service';
import { SupplierService } from '../../../core/services/supplier.service';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PriceList } from '../../../core/services/pricelist.service';
import { PurchaseFormComponent } from './purchase-form.component';
import Swal from 'sweetalert2';

describe('PurchaseFormComponent catalog readiness', () => {
  it('protects added lines when leaving and allows navigation after saving', async () => {
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: {} }, { provide: ProductService, useValue: {} },
      { provide: BranchService, useValue: {} }, { provide: PriceListService, useValue: {} },
      { provide: PurchaseService, useValue: {} }, { provide: ApiService, useValue: {} },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PurchaseFormComponent());
    const dialog = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: false } as never);
    try {
      component.loading = false;
      expect(await component.canDeactivate()).toBe(true);
      component.addItem();
      expect(component.purchaseForm.dirty).toBe(true);
      expect(await component.canDeactivate()).toBe(false);
      component.purchaseForm.markAsPristine();
      expect(await component.canDeactivate()).toBe(true);
    } finally { dialog.mockRestore(); }
  });
  it('associates an out-of-catalog variant only on confirmation without changing purchase cost', async () => {
    const post = vi.fn().mockReturnValue(of({ id: 'link', supplier_id: 's1', product_id: 'p1', variant_id: 'v1', supplier_sku: 'EXT' }));
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: {} }, { provide: ProductService, useValue: {} },
      { provide: BranchService, useValue: {} }, { provide: PriceListService, useValue: {} },
      { provide: PurchaseService, useValue: {} }, { provide: ApiService, useValue: { post } },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } },
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new PurchaseFormComponent());
    component.purchaseForm.patchValue({ supplier_id: 's1' });
    component.addItem();
    const row = component.items.at(0);
    row.patchValue({ product_id: 'p1', variant_id: 'v1', unit_cost: 42 });
    const dialog = vi.spyOn(Swal, 'fire').mockResolvedValueOnce({ isConfirmed: false } as never)
      .mockResolvedValueOnce({ isConfirmed: true, value: ' EXT ' } as never).mockResolvedValue({} as never);
    try {
      await component.associateSupplier(row);
      expect(post).not.toHaveBeenCalled();
      await component.associateSupplier(row);
      expect(post).toHaveBeenCalledWith('/supplier-product-links/', {
        supplier_id: 's1', product_id: 'p1', variant_id: 'v1', supplier_sku: 'EXT', is_preferred: false
      });
      expect(row.get('unit_cost')?.value).toBe(42);
      expect(component.canAssociateSupplier(row)).toBe(false);
    } finally { dialog.mockRestore(); }
  });

  it('uses a matching supplier variant offer as the proposed cost and keeps another currency manual', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: { getSuppliers: vi.fn().mockReturnValue(of([])) } },
      { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
      { provide: PriceListService, useValue: { getPriceLists: vi.fn().mockReturnValue(of([])) } },
      { provide: PurchaseService, useValue: {} },
      { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([])) } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PurchaseFormComponent());
    component.addItem();
    component.supplierOffers = [
      { id: 'offer-general', supplier_id: 'supplier-a', product_id: 'p1', supplier_sku: 'N-BASE', unit_cost: 9000, currency: 'COP', is_preferred: true },
      { id: 'offer-1', supplier_id: 'supplier-a', product_id: 'p1', variant_id: 'v1', supplier_sku: 'N-160', unit_cost: 12500, currency: 'COP', is_preferred: false }
    ];
    component.products = [{ id: 'p1', name: 'Sábana', sku: 'INT-1', barcode: '750001', variants: [
      { id: 'v1', name: '160', sku: 'INT-160', barcode: '750160', cost_extra: 1000 }
    ] } as never];
    component.prepareSearchableItems();
    expect(component.searchableItems[0].display).toContain('N-BASE');
    expect(component.searchableItems[1].display).toContain('N-160');
    component.updateRowWithItem(component.items.at(0) as FormGroup, { id: 'p1', name: 'Sábana', cost: 9000 } as never, { id: 'v1', name: '160', cost_extra: 1000 } as never);
    expect(component.items.at(0).get('unit_cost')?.value).toBe(12500);
    expect(component.supplierOfferForRow(component.items.at(0))?.supplier_sku).toBe('N-160');

    component.supplierOffers = [{ id: 'offer-2', supplier_id: 'supplier-a', product_id: 'p1', variant_id: 'v1', unit_cost: 10, currency: 'USD', is_preferred: true }];
    component.updateRowWithItem(component.items.at(0) as FormGroup, { id: 'p1', name: 'Sábana', cost: 9000 } as never, { id: 'v1', name: '160', cost_extra: 1000 } as never);
    expect(component.items.at(0).get('unit_cost')?.value).toBe(10000);
    expect(component.supplierOfferNotice).toContain('no hay conversión configurada');
    component.supplierOffers = [{ id: 'offer-3', supplier_id: 'supplier-a', product_id: 'p1', variant_id: 'v1', unit_cost: 12, is_preferred: true }];
    component.updateRowWithItem(component.items.at(0) as FormGroup, { id: 'p1', name: 'Sábana', cost: 9000 } as never, { id: 'v1', name: '160', cost_extra: 1000 } as never);
    expect(component.items.at(0).get('unit_cost')?.value).toBe(10000);
    expect(component.supplierOfferNotice).toContain('desconocida');
  });

  it('ignores a stale price-list response and restores manual-cost mode when the list is cleared', () => {
    const older = new Subject<PriceList>();
    const newer = new Subject<PriceList>();
    const priceListService = {
      getPriceLists: vi.fn().mockReturnValue(of([])),
      getPriceList: vi.fn((id: string) => id === 'older' ? older : newer)
    };
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: { getSuppliers: vi.fn().mockReturnValue(of([])) } },
      { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
      { provide: PriceListService, useValue: priceListService },
      { provide: PurchaseService, useValue: {} },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new PurchaseFormComponent());
    component.loadDependencies();
    component.addItem();
    component.items.at(0).patchValue({ product_id: 'p1', quantity: 2, unit_cost: 10 });
    component.purchaseForm.patchValue({ price_list_id: 'older' }, { emitEvent: false });
    component.handlePriceListChange('older');
    component.purchaseForm.patchValue({ price_list_id: 'newer' }, { emitEvent: false });
    component.handlePriceListChange('newer');
    const list = (id: string, name: string, price: number): PriceList => ({
      id, name, type: 'PURCHASE', currency: 'COP', active: true, pricing_mode: 'FIXED',
      base_source: 'INTERNAL_COST', adjustment_value: 0, rounding_mode: 'NEAREST', rounding_step: 1,
      items: [{ product_id: 'p1', min_quantity: 0, price }]
    });
    newer.next(list('newer', 'Actual', 15));
    older.next(list('older', 'Obsoleta', 30));
    expect(component.currentPriceList?.id).toBe('newer');
    expect(component.items.at(0).get('unit_cost')?.value).toBe(15);

    component.purchaseForm.patchValue({ price_list_id: '' }, { emitEvent: false });
    component.handlePriceListChange('');
    expect(component.currentPriceList).toBeNull();
    expect(component.priceListNotice).toContain('Costo manual');
    expect(component.items.at(0).get('unit_cost')?.value).toBe(15);
  });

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
