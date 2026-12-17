import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { EcommerceContextService } from '../../../core/services/ecommerce-context.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PriceListService } from '../../../core/services/pricelist.service';
import { StorefrontAdminService } from '../../../core/services/storefront-admin.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { EcommerceSettingsComponent } from './ecommerce-settings.component';

describe('EcommerceSettingsComponent saved configuration safety', () => {
  it('blocks creating or updating settings until storefront and reference data loads succeed', () => {
    const storefronts = {
      getStorefronts: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])),
      getDomains: vi.fn().mockReturnValue(of([])),
      createStorefront: vi.fn(),
      updateStorefront: vi.fn()
    };
    const priceLists = { getPriceLists: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    const api = { get: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    TestBed.configureTestingModule({ providers: [
      { provide: StorefrontAdminService, useValue: storefronts },
      { provide: EcommerceContextService, useValue: { resolveSelectedStorefront: () => '', setSelectedStorefrontId: vi.fn() } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      { provide: ApiService, useValue: api },
      { provide: PriceListService, useValue: priceLists }
    ] });
    const component = TestBed.runInInjectionContext(() => new EcommerceSettingsComponent());

    component.loadStorefronts();
    component.loadReferenceData();
    expect(component.storefrontsLoaded).toBe(false);
    expect(component.priceListsLoaded).toBe(false);
    expect(component.warehousesLoaded).toBe(false);
    expect(component.canSaveStorefront).toBe(false);
    component.saveStorefront();
    expect(storefronts.createStorefront).not.toHaveBeenCalled();

    component.loadStorefronts();
    component.loadReferenceData();
    expect(component.storefrontsLoaded).toBe(true);
    expect(component.domainsLoaded).toBe(true);
    expect(component.priceListsLoaded).toBe(true);
    expect(component.warehousesLoaded).toBe(true);
    expect(component.canSaveStorefront).toBe(true);
  });
});
