import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { AuthService } from './auth.service';
import { PermissionService } from './permission.service';

describe('PermissionService storefront scopes', () => {
  it('lets a promotions editor enter the store workspace without granting payments or core settings', () => {
    TestBed.configureTestingModule({
      providers: [{
        provide: AuthService,
        useValue: { currentUserValue: { is_superuser: false, role: { permissions: { manage_storefront_promotions: true } } } }
      }]
    });
    const permissions = TestBed.inject(PermissionService);

    expect(permissions.hasPermission('view_storefront')).toBe(true);
    expect(permissions.hasPermission('manage_storefront_promotions')).toBe(true);
    expect(permissions.hasPermission('manage_storefront_payments')).toBe(false);
    expect(permissions.hasPermission('manage_storefront')).toBe(false);
  });

  it('keeps legacy company managers compatible while explicit store scopes remain independent', () => {
    TestBed.configureTestingModule({
      providers: [{
        provide: AuthService,
        useValue: { currentUserValue: { is_superuser: false, role: { permissions: { manage_company: true } } } }
      }]
    });
    const permissions = TestBed.inject(PermissionService);

    expect(permissions.hasPermission('manage_storefront')).toBe(true);
    expect(permissions.hasPermission('manage_storefront_content')).toBe(true);
    expect(permissions.hasPermission('manage_storefront_promotions')).toBe(true);
    expect(permissions.hasPermission('manage_storefront_payments')).toBe(true);
  });
});
