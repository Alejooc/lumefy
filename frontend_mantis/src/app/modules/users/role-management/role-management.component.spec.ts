import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../../core/services/permission.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { UserService } from '../user.service';
import { RoleManagementComponent } from './role-management.component';

describe('RoleManagementComponent loading states', () => {
  it('keeps role editing unavailable after a failed load and enables it after retry', async () => {
    const users = { getRoles: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: UserService, useValue: users },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new RoleManagementComponent());
    component.loadRoles();
    expect(component.loadError).toBeTruthy();
    expect(component.hasLoaded).toBe(false);

    component.loadRoles();
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    expect(component.roles).toEqual([]);
  });

  it('normalizes a custom POS role to the sales permissions required by the API', async () => {
    const users = {
      getRoles: vi.fn().mockReturnValue(of([])),
      createRole: vi.fn().mockReturnValue(of({}))
    };
    await TestBed.configureTestingModule({ providers: [
      { provide: UserService, useValue: users },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new RoleManagementComponent());
    const permissions = component.roleForm.get('permissions')!;
    component.roleForm.get('name')!.setValue('Caja personalizada');
    permissions.get('pos_access')!.setValue(true);

    component.saveRole();

    expect(users.createRole).toHaveBeenCalledWith(expect.objectContaining({
      permissions: expect.objectContaining({
        pos_access: true,
        create_sales: true,
        view_sales: true
      })
    }));
  });
});
