import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { EcommerceContextService } from 'src/app/core/services/ecommerce-context.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { StorefrontAdminService } from 'src/app/core/services/storefront-admin.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';

import { EcommerceProductsComponent } from './ecommerce-products.component';

describe('EcommerceProductsComponent', () => {
  const storefront = { id: 'store-1', name: 'Tienda principal', currency: 'COP' };
  const products = [
    { id: 'p-1', name: 'Producto A', sku: 'A-1', price: 25000, is_published: false },
    { id: 'p-2', name: 'Producto B', sku: 'B-1', price: 35000, is_published: true }
  ];

  it('publishes only selected products in the resolved tenant store', async () => {
    const service = {
      getStorefronts: vi.fn().mockReturnValue(of([storefront])),
      getEcommercePublishableProducts: vi.fn().mockReturnValue(of(products)),
      publishProductsToStorefront: vi.fn().mockReturnValue(of({ published: 1 }))
    };
    const context = { resolveSelectedStorefront: () => storefront.id };
    const permissions = { hasPermission: () => true };
    const swal = { confirm: vi.fn().mockResolvedValue({ isConfirmed: true }), success: vi.fn(), error: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [EcommerceProductsComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: service },
        { provide: EcommerceContextService, useValue: context },
        { provide: PermissionService, useValue: permissions },
        { provide: SweetAlertService, useValue: swal }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceProductsComponent());
    component.ngOnInit();
    component.selectedIds.add('p-1');
    await component.publishSelected();

    expect(service.getEcommercePublishableProducts).toHaveBeenCalledWith('store-1', { search: '', skip: 0, limit: 26 });
    expect(service.publishProductsToStorefront).toHaveBeenCalledWith('store-1', ['p-1']);
    expect(component.products).toEqual(products);
  });

  it('does not load or publish products without content permission', async () => {
    const service = {
      getStorefronts: vi.fn(),
      getEcommercePublishableProducts: vi.fn(),
      publishProductsToStorefront: vi.fn()
    };
    const swal = { confirm: vi.fn(), error: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [EcommerceProductsComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: service },
        { provide: EcommerceContextService, useValue: {} },
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: SweetAlertService, useValue: swal }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new EcommerceProductsComponent());
    component.ngOnInit();
    component.selectedIds.add('p-1');
    await component.publishSelected();

    expect(component.errorMessage).toContain('Necesitas permiso');
    expect(service.getStorefronts).not.toHaveBeenCalled();
    expect(service.publishProductsToStorefront).not.toHaveBeenCalled();
  });
});
