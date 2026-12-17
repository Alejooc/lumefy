import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom, Observable, of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { PosAccessGuard } from './pos-access.guard';
import { PermissionService } from './services/permission.service';
import { PosService } from './services/pos.service';

describe('PosAccessGuard', () => {
  let guard: PosAccessGuard;
  let granted: Set<string>;
  const router = { navigate: vi.fn() };
  const pos = { getConfig: vi.fn() };

  beforeEach(() => {
    granted = new Set();
    router.navigate.mockReset();
    pos.getConfig.mockReset().mockReturnValue(of({}));
    TestBed.configureTestingModule({ providers: [
      PosAccessGuard,
      { provide: Router, useValue: router },
      { provide: PosService, useValue: pos },
      { provide: PermissionService, useValue: { hasPermission: (permission: string) => granted.has(permission) } }
    ] });
    guard = TestBed.inject(PosAccessGuard);
  });

  it('denies a sales-only profile before requesting POS config', async () => {
    granted.add('create_sales');

    expect(await firstValueFrom(guard.canActivate() as Observable<boolean>)).toBe(false);
    expect(pos.getConfig).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/access-denied'], {
      queryParams: { forbidden: 'pos_access' }
    });
  });

  it('allows a custom POS profile with create_sales and pos_access', async () => {
    granted.add('create_sales');
    granted.add('pos_access');

    expect(await firstValueFrom(guard.canActivate() as Observable<boolean>)).toBe(true);
    expect(pos.getConfig).toHaveBeenCalledOnce();
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('allows the broad manage_sales permission as the API does', async () => {
    granted.add('manage_sales');

    expect(await firstValueFrom(guard.canActivate() as Observable<boolean>)).toBe(true);
    expect(pos.getConfig).toHaveBeenCalledOnce();
  });

  it('routes an authorized user to app availability when POS is not installed', async () => {
    granted.add('create_sales');
    granted.add('pos_access');
    pos.getConfig.mockReturnValue(throwError(() => ({ status: 403 })));

    expect(await firstValueFrom(guard.canActivate() as Observable<boolean>)).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/apps/store'], {
      queryParams: { unavailable: 'pos_module' }
    });
  });
});
