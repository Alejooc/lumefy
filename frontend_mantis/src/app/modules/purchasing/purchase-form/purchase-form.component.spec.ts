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
});
