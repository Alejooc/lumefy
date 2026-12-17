import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, UrlTree } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { firstValueFrom, Observable, of, throwError } from 'rxjs';

import { AppAccessGuard } from './app-access.guard';
import { AppMarketplaceService } from './services/app-marketplace.service';
import { PermissionService } from './services/permission.service';

describe('AppAccessGuard', () => {
  let guard: AppAccessGuard;
  const apps = { getAvailability: vi.fn() };
  const permissions = { hasPermission: vi.fn<(permission: string) => boolean>() };
  const unavailableTree = {} as UrlTree;
  const router = { createUrlTree: vi.fn(() => unavailableTree) };

  beforeEach(() => {
    apps.getAvailability.mockReset();
    permissions.hasPermission.mockReset();
    router.createUrlTree.mockClear();
    TestBed.configureTestingModule({
      providers: [
        AppAccessGuard,
        { provide: AppMarketplaceService, useValue: apps },
        { provide: PermissionService, useValue: permissions },
        { provide: Router, useValue: router as unknown as Router }
      ]
    });
    guard = TestBed.inject(AppAccessGuard);
  });

  it('allows a direct URL only when its app is enabled for the tenant', async () => {
    apps.getAvailability.mockReturnValue(of([{ slug: 'ecommerce', is_enabled: true }]));
    permissions.hasPermission.mockReturnValue(true);

    await expect(firstValueFrom(guard.canActivate({ data: { appSlug: 'ecommerce', requiredPermission: 'manage_company' } } as unknown as ActivatedRouteSnapshot) as Observable<true | UrlTree>))
      .resolves.toBe(true);
    expect(apps.getAvailability).toHaveBeenCalledOnce();
    expect(router.createUrlTree).not.toHaveBeenCalled();
  });

  it('redirects a direct URL when the app is disabled or absent', async () => {
    apps.getAvailability.mockReturnValue(of([{ slug: 'ecommerce', is_enabled: false }]));
    permissions.hasPermission.mockReturnValue(true);

    await expect(firstValueFrom(guard.canActivate({ data: { appSlug: 'ecommerce', requiredPermission: 'manage_company' } } as unknown as ActivatedRouteSnapshot) as Observable<true | UrlTree>))
      .resolves.toBe(unavailableTree);
    expect(router.createUrlTree).toHaveBeenCalledWith(['/apps/store'], { queryParams: { unavailable: 'ecommerce' } });
  });

  it('denies a direct URL before checking app availability when permission is missing', async () => {
    permissions.hasPermission.mockReturnValue(false);

    await expect(firstValueFrom(guard.canActivate({ data: { appSlug: 'ecommerce', requiredPermission: 'manage_company' } } as unknown as ActivatedRouteSnapshot) as Observable<true | UrlTree>))
      .resolves.toBe(unavailableTree);
    expect(apps.getAvailability).not.toHaveBeenCalled();
    expect(router.createUrlTree).toHaveBeenCalledWith(['/access-denied'], { queryParams: { unavailable: 'ecommerce' } });
  });

  it('fails closed when tenant app availability cannot be loaded', async () => {
    apps.getAvailability.mockReturnValue(throwError(() => new Error('offline')));
    permissions.hasPermission.mockReturnValue(false);

    await expect(firstValueFrom(guard.canActivate({ data: { appSlug: 'ecommerce' } } as unknown as ActivatedRouteSnapshot) as Observable<true | UrlTree>))
      .resolves.toBe(unavailableTree);
  });
});
