import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, UrlTree } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PermissionGuard } from './permission.guard';
import { PermissionService } from './services/permission.service';

describe('PermissionGuard', () => {
  let guard: PermissionGuard;
  const permissions = {
    hasPermission: vi.fn<(permission: string) => boolean>(),
    hasAnyPermission: vi.fn<(required: string[]) => boolean>()
  };
  const router = {
    createUrlTree: vi.fn(() => accessDeniedTree)
  };
  const accessDeniedTree = {} as UrlTree;

  beforeEach(() => {
    permissions.hasPermission.mockReset();
    permissions.hasAnyPermission.mockReset();
    router.createUrlTree.mockClear();

    TestBed.configureTestingModule({
      providers: [
        PermissionGuard,
        { provide: PermissionService, useValue: permissions },
        { provide: Router, useValue: router as unknown as Router }
      ]
    });
    guard = TestBed.inject(PermissionGuard);
  });

  it('allows a route when its required permission is present', () => {
    permissions.hasPermission.mockReturnValue(true);

    expect(guard.canActivate({ data: { requiredPermission: 'view_sales' } } as unknown as ActivatedRouteSnapshot)).toBe(true);
    expect(router.createUrlTree).not.toHaveBeenCalled();
  });

  it('redirects a denied route and explains the required permission', () => {
    permissions.hasPermission.mockReturnValue(false);

    expect(guard.canActivate({ data: { requiredPermission: 'manage_sales' } } as unknown as ActivatedRouteSnapshot)).toBe(accessDeniedTree);
    expect(router.createUrlTree).toHaveBeenCalledWith(['/access-denied'], {
      queryParams: { forbidden: 'manage_sales' }
    });
  });

  it('allows a route when any alternative permission is present', () => {
    permissions.hasAnyPermission.mockReturnValue(true);

    expect(guard.canActivate({ data: { requiredAnyPermission: ['view_sales', 'manage_sales'] } } as unknown as ActivatedRouteSnapshot)).toBe(true);
    expect(permissions.hasAnyPermission).toHaveBeenCalledWith(['view_sales', 'manage_sales']);
  });

  it('requires every permission in a combined route policy', () => {
    permissions.hasPermission.mockImplementation((permission) => permission === 'manage_users');

    expect(guard.canActivate({ data: { requiredPermissions: ['manage_users', 'manage_company'] } } as unknown as ActivatedRouteSnapshot)).toBe(accessDeniedTree);
    expect(router.createUrlTree).toHaveBeenCalledWith(['/access-denied'], {
      queryParams: { forbidden: 'manage_company' }
    });
  });

  it('fails closed when the guard has no permission policy configured', () => {
    expect(guard.canActivate({ data: {} } as unknown as ActivatedRouteSnapshot)).toBe(accessDeniedTree);
    expect(router.createUrlTree).toHaveBeenCalledWith(['/access-denied'], {
      queryParams: { forbidden: 'configuration' }
    });
  });
});
