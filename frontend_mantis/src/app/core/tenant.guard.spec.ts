import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from './services/auth.service';
import { TenantGuard } from './tenant.guard';

describe('TenantGuard', () => {
  it('reevaluates the active company on direct navigation', () => {
    const auth = { currentUserValue: { company_id: 'a', is_superuser: false } as
      { company_id?: string; is_superuser: boolean } | null };
    const router = { navigate: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      TenantGuard, { provide: AuthService, useValue: auth }, { provide: Router, useValue: router }
    ] });
    const guard = TestBed.inject(TenantGuard);
    const check = () => guard.canActivate({} as never, {} as never);
    expect(check()).toBe(true);
    auth.currentUserValue = { company_id: 'b', is_superuser: false };
    expect(check()).toBe(true);
    auth.currentUserValue = { is_superuser: true };
    expect(check()).toBe(false);
    expect(router.navigate).toHaveBeenLastCalledWith(['/admin/dashboard'], { queryParams: undefined });
    auth.currentUserValue = null;
    expect(check()).toBe(false);
    expect(router.navigate).toHaveBeenLastCalledWith(['/access-denied'], { queryParams: { company: 'required' } });
  });
});
