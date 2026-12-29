import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BranchService } from '../../../core/services/branch.service';
import { SaleService } from '../../../core/services/sale.service';
import { Product, ProductService } from '../../../core/services/product.service';
import { ClientService } from '../../clients/client.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { saleOptions, SalesFormComponent } from './sales-form.component';

describe('Sales order search', () => {
  const product = {
    id: 'p1', name: 'Sábana', sku: 'BASE', price: 100, variants: [
      { id: 'v1', name: 'Doble', sku: 'REF-A', barcode: '123', price_extra: 10 },
      { id: 'v2', name: 'Queen', sku: 'REF-B', barcode: '456', price: 125 }
    ]
  } as Product;

  it('blocks leaving an uncertain creation until the same request is recovered', async () => {
    TestBed.configureTestingModule({ providers: [
      { provide: SaleService, useValue: {} }, { provide: ProductService, useValue: {} },
      { provide: BranchService, useValue: {} }, { provide: ClientService, useValue: {} },
      { provide: PermissionService, useValue: {} }, { provide: AuthService, useValue: {} },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.createOutcomeUnknown = true;
    expect(await component.canDeactivate()).toBe(false);
    expect(component.error).toContain('Reintenta');
  });

  it('keeps the matching variant and resolves its price without selling the parent', () => {
    expect(saleOptions([product], 'ref-a')).toMatchObject([{ product_id: 'p1', variant_id: 'v1', price: 110 }]);
    expect(saleOptions([product], '456')).toMatchObject([{ variant_id: 'v2', price: 125 }]);
    expect(saleOptions([product], 'BASE')).toHaveLength(2);
    expect(saleOptions([{ ...product, sale_ok: false }])).toEqual([]);
    expect(saleOptions([{ ...product, variants: [] }])).toMatchObject([{ variant_id: null, sku: 'BASE' }]);
  });

  it('submits the variant and new client while preserving other lines and quantities', () => {
    const createSale = vi.fn().mockReturnValue(of());
    const createClient = vi.fn().mockReturnValue(of({ id: 'c1', name: 'Ana' }));
    TestBed.configureTestingModule({ providers: [
      { provide: SaleService, useValue: { createSale, getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn().mockReturnValue(of({ items: [] })) } },
      { provide: ProductService, useValue: {} },
      { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: { createClient } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: AuthService, useValue: {} },
      { provide: Router, useValue: {} },
      { provide: ActivatedRoute, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.catalogsLoaded = true;
    component.saleForm.patchValue({ branch_id: 'b1' });
    component.addItem();
    component.addItem();
    const [first, second] = saleOptions([product]);
    component.items.at(0).patchValue({ selection: first, quantity: 2 });
    component.items.at(1).patchValue({ selection: second });
    component.clientOpen = true;
    component.onSubmit();
    expect(createSale).not.toHaveBeenCalled();
    component.quickClient.patchValue({ name: 'Ana' });
    component.createClient();
    component.onSubmit();
    expect(createSale.mock.calls[0][0]).toMatchObject({ client_id: 'c1', total: 345, items: [
      { product_id: 'p1', variant_id: 'v1', quantity: 2, price: 110 },
      { product_id: 'p1', variant_id: 'v2', quantity: 1, price: 125 }
    ] });
  });
});

describe('SalesFormComponent catalog readiness', () => {
  it('blocks order submission after a required catalog fails and allows retry after recovery', () => {
    const products = { getProducts: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([{ id: 'p1', name: 'Producto', price: 10 }])) };
    const branches = { getBranches: vi.fn().mockReturnValue(of([{ id: 'b1', name: 'Sucursal' }])) };
    const clients = { getClients: vi.fn().mockReturnValue(of([])) };
    const saleService = { createSale: vi.fn(), getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn().mockReturnValue(of({ items: [] })) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: products },
      { provide: BranchService, useValue: branches },
      { provide: ClientService, useValue: clients },
      { provide: SaleService, useValue: saleService },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: { url: '/sales/create', navigate: vi.fn() } },
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => null }) } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    expect(component.currencyCode).toBe('COP');

    component.loadDependencies();
    expect(component.catalogsLoaded).toBe(false);
    expect(component.catalogErrors).toContain('No se pudo cargar el catálogo de productos.');
    component.onSubmit();
    expect(saleService.createSale).not.toHaveBeenCalled();

    component.loadDependencies();
    expect(component.catalogsLoaded).toBe(true);
    expect(component.catalogErrors).toEqual([]);
    expect(component.branches).toHaveLength(1);
  });

  it('does not request clients or block a sale when the role cannot view them', () => {
    const products = { getProducts: vi.fn().mockReturnValue(of([{ id: 'p1', name: 'Producto', price: 10 }])) };
    const branches = { getBranches: vi.fn().mockReturnValue(of([{ id: 'b1', name: 'Sucursal' }])) };
    const clients = { getClients: vi.fn().mockReturnValue(throwError(() => new Error('forbidden'))), createClient: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: products },
      { provide: BranchService, useValue: branches },
      { provide: ClientService, useValue: clients },
      { provide: SaleService, useValue: { createSale: vi.fn(), getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn().mockReturnValue(of({ items: [] })) } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: PermissionService, useValue: { hasPermission: () => false } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: { url: '/sales/order', navigate: vi.fn() } },
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => null }) } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());

    component.loadDependencies();

    expect(component.catalogsLoaded).toBe(true);
    expect(component.catalogErrors).toEqual([]);
    expect(clients.getClients).not.toHaveBeenCalled();
    expect(component.clients).toEqual([]);
    expect(component.clientCatalogError).toBe('');
    expect(component.canManageClients).toBe(false);
    component.quickClient.patchValue({ name: 'Ana' });
    component.createClient();
    expect(clients.createClient).not.toHaveBeenCalled();
  });

  it('searches beyond the initial catalog and ignores a stale response', () => {
    const pending = new Subject<Product[]>();
    const products = { getProducts: vi.fn().mockReturnValueOnce(pending)
      .mockReturnValueOnce(of([{ id: 'p101', name: 'Producto', sku: 'SKU-101', price: 42 }])) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: products },
      { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: SaleService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn().mockReturnValue(of({ items: [] })) } },
      { provide: AuthService, useValue: {} },
      { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} },
      { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    vi.useFakeTimers();
    try {
      component.productTerms.next('SKU-1');
      vi.advanceTimersByTime(250);
      component.productTerms.next('SKU-101');
      vi.advanceTimersByTime(250);
      pending.next([]);
      expect(products.getProducts).toHaveBeenLastCalledWith('SKU-101', 0, 100);
      expect(component.products).toMatchObject([{ product_id: 'p101', sku: 'SKU-101' }]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('loads later product matches when the selector reaches the end of its first page', () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({ id: `p${index}`, name: `Producto ${index}`, price: 10 }));
    firstPage[0] = { ...firstPage[0], variants: [{ id: 'v1', name: 'A' }, { id: 'v2', name: 'B' }] } as typeof firstPage[0];
    const products = { getProducts: vi.fn().mockReturnValueOnce(of(firstPage))
      .mockReturnValueOnce(of([{ id: 'p100', name: 'Producto 100', price: 12 }])) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: products }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} }, { provide: SaleService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn().mockReturnValue(of({ items: [] })) } },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    vi.useFakeTimers();
    try {
      component.productTerms.next('Producto');
      vi.advanceTimersByTime(250);
      expect(component.products).toHaveLength(101);
      component.loadMoreProducts();
      expect(products.getProducts).toHaveBeenLastCalledWith('Producto', 100, 100);
      expect(component.products).toHaveLength(102);
    } finally {
      vi.useRealTimers();
    }
  });

  it('loads later client matches without losing the selected catalog page', () => {
    const firstPage = Array.from({ length: 100 }, (_, index) => ({ id: `c${index}`, name: `Cliente ${index}` }));
    const clients = { getClients: vi.fn().mockReturnValueOnce(of(firstPage))
      .mockReturnValueOnce(of([{ id: 'c100', name: 'Cliente 100' }])) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: {} }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: clients }, { provide: SaleService, useValue: {} },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    vi.useFakeTimers();
    try {
      component.clientTerms.next('Cliente');
      vi.advanceTimersByTime(250);
      expect(component.clients).toHaveLength(100);
      component.loadMoreClients();
      expect(clients.getClients).toHaveBeenLastCalledWith({ q: 'Cliente', skip: 100, limit: 100 });
      expect(component.clients).toHaveLength(101);
    } finally {
      vi.useRealTimers();
    }
  });

  it('handles scanner Enter without submitting and increments only the matching variant line', () => {
    const products = { getProducts: vi.fn().mockReturnValue(of([{
      id: 'p1', name: 'Camisa', price: 20, variants: [
        { id: 'v1', product_id: 'p1', name: 'Azul', sku: 'BLUE', price: 20, price_extra: 0, cost_extra: 0 },
        { id: 'v2', product_id: 'p1', name: 'Roja', sku: 'RED', price: 22, price_extra: 2, cost_extra: 0 }
      ]
    }])) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: products }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} }, { provide: SaleService, useValue: { getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn().mockReturnValue(of({ items: [] })) } },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.scannerCode = 'BLUE';
    const event = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.scanProduct(event);
    expect(event.defaultPrevented).toBe(true);
    component.scannerCode = 'BLUE';
    component.scanProduct(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(component.items.length).toBe(1);
    expect(component.items.at(0).value).toMatchObject({ selection: { product_id: 'p1', variant_id: 'v1' }, quantity: 2, price: 20 });
    component.scannerCode = 'RED';
    component.scanProduct(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(component.items.length).toBe(2);
    expect(component.items.at(1).value).toMatchObject({ selection: { product_id: 'p1', variant_id: 'v2' }, quantity: 1, price: 22 });
  });

  it('applies and locks the effective client price list to match the server price', () => {
    const sales = { getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn()
      .mockImplementation((clientId: string | null) => of({ price_list_id: clientId === 'c1' ? 'list-1' : null,
        items: [{ product_id: 'p1', variant_id: null, price: clientId === 'c1' ? 12 : 14 }] })) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: {} }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} }, { provide: SaleService, useValue: sales },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.addItem();
    component.items.at(0).patchValue({ selection: { product_id: 'p1', variant_id: null, name: 'Producto', price: 10 } }, { emitEvent: false });
    component.saleForm.patchValue({ client_id: 'c1' });
    expect(component.items.at(0).get('price')?.value).toBe(12);
    component.items.at(0).get('price')?.setValue(15);
    component.markManualPrice(0);
    component.refreshEffectivePrices();
    expect(component.items.at(0).get('price')?.value).toBe(12);
    expect(component.effectivePriceListId).toBe('list-1');
    component.saleForm.patchValue({ client_id: 'c2' });
    expect(component.items.at(0).get('price')?.value).toBe(14);
    expect(component.effectivePriceListId).toBeNull();
  });

  it('ignores a stale price preview and keeps the newest list result', () => {
    const older = new Subject<{ price_list_id: string; items: Array<{ product_id: string; variant_id: null; price: number }> }>();
    const latest = new Subject<{ price_list_id: string; items: Array<{ product_id: string; variant_id: null; price: number }> }>();
    const sales = { getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn()
      .mockReturnValueOnce(older).mockReturnValueOnce(latest) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: {} }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} }, { provide: SaleService, useValue: sales },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.addItem();
    component.items.at(0).patchValue({ selection: { product_id: 'p1', variant_id: null, name: 'Producto', price: 10 } }, { emitEvent: false });
    component.saleForm.patchValue({ client_id: 'c1' }, { emitEvent: false });
    component.refreshEffectivePrices();
    component.refreshEffectivePrices();
    latest.next({ price_list_id: 'new-list', items: [{ product_id: 'p1', variant_id: null, price: 22 }] });
    older.next({ price_list_id: 'old-list', items: [{ product_id: 'p1', variant_id: null, price: 11 }] });
    expect(component.items.at(0).get('price')?.value).toBe(22);
    expect(component.effectivePriceListId).toBe('new-list');
    expect(component.pricingLoading).toBe(false);
  });

  it('clears price errors and ignores pending previews after removing the last line', () => {
    const pending = new Subject<{ price_list_id: string; items: Array<{ product_id: string; variant_id: null; price: number }> }>();
    const sales = { getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn().mockReturnValue(pending) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: {} }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} }, { provide: SaleService, useValue: sales },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.addItem();
    component.items.at(0).patchValue({ selection: { product_id: 'p1', variant_id: null, name: 'Producto', price: 10 } }, { emitEvent: false });
    component.refreshEffectivePrices();
    component.removeItem(0);
    pending.next({ price_list_id: 'old', items: [{ product_id: 'p1', variant_id: null, price: 12 }] });
    expect(component.pricingLoading).toBe(false);
    expect(component.effectivePriceListId).toBeNull();
    expect(component.pricingError).toBe('');
  });

  it('shows a recoverable price-preview error and blocks saving until retry succeeds', () => {
    const previewPrices = vi.fn()
      .mockReturnValueOnce(throwError(() => ({ status: 503 })))
      .mockReturnValueOnce(of({ price_list_id: 'list-1', items: [{ product_id: 'p1', variant_id: null, price: 12 }] }));
    const createSale = vi.fn().mockReturnValue(of({ id: 'sale-1' }));
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: {} }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} },
      { provide: SaleService, useValue: { previewPrices, createSale, getAvailability: vi.fn().mockReturnValue(of([])) } },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.catalogsLoaded = true;
    component.saleForm.patchValue({ branch_id: 'b1', client_id: 'c1' }, { emitEvent: false });
    component.addItem();
    component.items.at(0).patchValue({ selection: { product_id: 'p1', variant_id: null, name: 'Producto', price: 10 }, price: 10 }, { emitEvent: false });
    component.refreshEffectivePrices();

    expect(component.pricingError).toContain('No se pudo verificar');
    component.onSubmit();
    expect(createSale).not.toHaveBeenCalled();

    component.refreshEffectivePrices();
    expect(component.pricingError).toBe('');
    expect(component.items.at(0).get('price')?.value).toBe(12);
  });

  it('warns before leaving a dirty unsaved form', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: {} }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} }, { provide: SaleService, useValue: {} },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: {} }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.saleForm.markAsDirty();
    const event = { preventDefault: vi.fn(), returnValue: undefined } as unknown as BeforeUnloadEvent;
    component.warnBeforeUnload(event);
    expect(event.preventDefault).toHaveBeenCalledOnce();
    component.saleForm.markAsPristine();
    const cleanEvent = { preventDefault: vi.fn(), returnValue: undefined } as unknown as BeforeUnloadEvent;
    component.warnBeforeUnload(cleanEvent);
    expect(cleanEvent.preventDefault).not.toHaveBeenCalled();
  });

  it('retries an unknown create with the exact same idempotency key and body', () => {
    const pending = new Subject<unknown>();
    const retryPending = new Subject<unknown>();
    const sales = { getAvailability: vi.fn().mockReturnValue(of([])), previewPrices: vi.fn().mockReturnValue(of({ items: [] })),
      createSale: vi.fn().mockReturnValueOnce(pending).mockReturnValueOnce(retryPending) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: {} }, { provide: BranchService, useValue: {} },
      { provide: ClientService, useValue: {} }, { provide: SaleService, useValue: sales },
      { provide: AuthService, useValue: {} }, { provide: PermissionService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: { navigate: vi.fn() } }, { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.catalogsLoaded = true;
    component.saleForm.patchValue({ branch_id: 'b1' });
    component.addItem();
    component.items.at(0).patchValue({ selection: { product_id: 'p1', variant_id: null, name: 'Producto', price: 5 }, price: 5 });
    component.onSubmit();
    pending.error({ status: 0 });
    expect(component.createOutcomeUnknown).toBe(true);
    component.retryUncertainCreate();
    expect(sales.createSale).toHaveBeenCalledTimes(2);
    expect(sales.createSale.mock.calls[1]).toEqual(sales.createSale.mock.calls[0]);
  });
});

describe('Sales scanner with the initialized order form', () => {
  function initializedOrder(productsCatalog: Product[]) {
    const products = { getProducts: vi.fn().mockReturnValue(of(productsCatalog)) };
    const sales = {
      getAvailability: vi.fn().mockReturnValue(of([])),
      previewPrices: vi.fn().mockReturnValue(of({ items: [] })),
      createSale: vi.fn()
    };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: products },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([{ id: 'b1', name: 'Principal' }])) } },
      { provide: ClientService, useValue: { getClients: vi.fn().mockReturnValue(of([])) } },
      { provide: SaleService, useValue: sales },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: PermissionService, useValue: { hasPermission: () => false } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: { url: '/sales/order', navigate: vi.fn() } },
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => null }) } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    component.ngOnInit();
    component.saleForm.patchValue({ branch_id: 'b1' });
    return { component, products, sales };
  }

  it('reuses the initial empty row and increments the same scanned variant', () => {
    const product = {
      id: 'scan-product', name: 'Camisa', price: 20, variants: [
        { id: 'red', product_id: 'scan-product', name: 'Roja', sku: 'RED', price: 20, price_extra: 0, cost_extra: 0 },
        { id: 'blue', product_id: 'scan-product', name: 'Azul', sku: 'BLUE', price: 22, price_extra: 2, cost_extra: 0 }
      ]
    } as Product;
    const { component, sales } = initializedOrder([product]);
    expect(component.items.length).toBe(1);
    expect(component.items.at(0).get('selection')?.value).toBeNull();

    component.scannerCode = 'RED';
    const firstEnter = new KeyboardEvent('keydown', { key: 'Enter', cancelable: true });
    component.scanProduct(firstEnter);
    expect(firstEnter.defaultPrevented).toBe(true);
    expect(component.items.length).toBe(1);
    expect(component.items.at(0).value).toMatchObject({ selection: { variant_id: 'red' }, quantity: 1, price: 20 });
    expect(component.items.at(0).valid).toBe(true);

    component.scannerCode = 'RED';
    component.scanProduct(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(component.items.length).toBe(1);
    expect(component.items.at(0).get('quantity')?.value).toBe(2);
    expect(sales.createSale).not.toHaveBeenCalled();

    component.items.at(0).get('price')?.setValue(25);
    component.scannerCode = 'BLUE';
    component.scanProduct(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(component.items.length).toBe(2);
    expect(component.items.at(0).value).toMatchObject({ selection: { variant_id: 'red' }, quantity: 2, price: 25 });
    expect(component.items.at(1).value).toMatchObject({ selection: { variant_id: 'blue' }, quantity: 1, price: 22 });
  });

  it('does not create a row for an ambiguous or unknown scan', () => {
    const product = {
      id: 'scan-product', name: 'Camisa', price: 20, variants: [
        { id: 'red', product_id: 'scan-product', name: 'Roja', sku: 'DUP', price: 20, price_extra: 0, cost_extra: 0 },
        { id: 'blue', product_id: 'scan-product', name: 'Azul', sku: 'DUP', price: 22, price_extra: 2, cost_extra: 0 }
      ]
    } as Product;
    const { component } = initializedOrder([product]);
    component.scannerCode = 'DUP';
    component.scanProduct(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(component.items.length).toBe(1);
    expect(component.items.at(0).get('selection')?.value).toBeNull();
    expect(component.scannerMessage).toContain('varias variantes');

    component.scannerCode = 'MISSING';
    component.scanProduct(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }));
    expect(component.items.length).toBe(1);
    expect(component.scannerMessage).toContain('No se encontró');
  });
});
