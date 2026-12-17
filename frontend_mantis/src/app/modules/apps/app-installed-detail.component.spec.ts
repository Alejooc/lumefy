import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AppMarketplaceService } from '../../core/services/app-marketplace.service';
import { AuthService } from '../../core/services/auth.service';
import { PermissionService } from '../../core/services/permission.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { AppInstalledDetailComponent } from './app-installed-detail.component';

describe('Installed app detail recovery', () => {
  const create = (getInstalledDetail: ReturnType<typeof vi.fn>) => {
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'test' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: AppMarketplaceService, useValue: { getInstalledDetail } },
      { provide: AuthService, useValue: { currentUserValue: {} } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: { error: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new AppInstalledDetailComponent());
    vi.spyOn(component, 'loadEvents').mockImplementation(() => {});
    vi.spyOn(component, 'loadBilling').mockImplementation(() => {});
    return component;
  };

  it('recovers from a transient failure without leaving the page', () => {
    const detail = { name: 'App', settings: {}, config_schema: {} };
    const request = vi.fn().mockReturnValueOnce(throwError(() => ({ status: 503 }))).mockReturnValueOnce(of(detail));
    const component = create(request);
    component.slug = 'test';
    component.loadDetail();
    expect(component.detailLoadError).toBeTruthy();
    expect(component.detailCanRetry).toBe(true);
    component.loadDetail();
    expect(component.detailLoadError).toBe('');
    expect(component.appDetail).toBe(detail);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([403, 404])('does not offer retry for status %s', (status) => {
    const component = create(vi.fn().mockReturnValue(throwError(() => ({ status }))));
    component.loadDetail();
    expect(component.detailLoadError).toBeTruthy();
    expect(component.detailCanRetry).toBe(false);
    expect(component.loading).toBe(false);
  });
});
