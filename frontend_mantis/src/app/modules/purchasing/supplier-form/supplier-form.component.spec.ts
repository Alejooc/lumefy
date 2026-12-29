import { TestBed } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { SupplierService } from '../../../core/services/supplier.service';
import { PriceListService } from '../../../core/services/pricelist.service';
import { SupplierFormComponent } from './supplier-form.component';

describe('SupplierFormComponent cost list recovery', () => {
  it('recovers an assigned list outside the first page', () => {
    const prices = {
      getPriceLists: vi.fn(() => of([{ id: 'first' }])),
      getPriceList: vi.fn(() => of({ id: 'assigned', name: 'Costos QA' }))
    };
    const suppliers = { getSupplier: vi.fn(() => of({ name: 'Proveedor QA', price_list_id: 'assigned' })) };
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: suppliers }, { provide: PriceListService, useValue: prices },
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SupplierFormComponent());
    component.loadPriceLists();
    component.loadSupplier('supplier-qa');
    expect(prices.getPriceList).toHaveBeenCalledWith('assigned', true);
    expect(component.priceLists[0].id).toBe('assigned');
    expect(component.supplierForm.value.price_list_id).toBe('assigned');
  });

  it('blocks saving until the assigned list can be recovered', () => {
    const suppliers = {
      getSupplier: vi.fn(() => of({ name: 'Proveedor QA', price_list_id: 'assigned' })),
      updateSupplier: vi.fn()
    };
    const prices = { getPriceLists: vi.fn(() => of([])), getPriceList: vi.fn(() => throwError(() => new Error('offline'))) };
    TestBed.configureTestingModule({ providers: [
      { provide: SupplierService, useValue: suppliers }, { provide: PriceListService, useValue: prices },
      { provide: ActivatedRoute, useValue: {} }, { provide: Router, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SupplierFormComponent());
    component.isEditMode = true; component.supplierId = 'supplier-qa';
    component.loadSupplier('supplier-qa'); component.loadPriceLists(); component.onSubmit();
    expect(component.priceListError).toBeTruthy();
    expect(suppliers.updateSupplier).not.toHaveBeenCalled();
  });
});
