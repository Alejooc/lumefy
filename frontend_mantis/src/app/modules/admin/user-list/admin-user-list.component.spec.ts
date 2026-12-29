import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../core/services/auth.service';
import { AdminService } from '../admin.service';
import { UserService } from '../../users/user.service';
import { AdminUserListComponent } from './admin-user-list.component';

describe('AdminUserListComponent loading states', () => {
  it('ignores a previous search that finishes after a newer one', async () => {
    const old = new Subject<never[]>(), current = new Subject<never[]>();
    const admin = { getUsers: vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(current) };
    await TestBed.configureTestingModule({ providers: [
      { provide: AdminService, useValue: admin },
      { provide: UserService, useValue: {} },
      { provide: AuthService, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new AdminUserListComponent());
    component.searchTerm = 'anterior';
    component.loadUsers();
    component.searchTerm = 'actual';
    component.loadUsers();
    current.next([]);
    old.error(new Error('respuesta antigua'));
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    component.ngOnDestroy();
  });
  it('preserves the search context and distinguishes a platform user-load error from no matches', async () => {
    const admin = { getUsers: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: AdminService, useValue: admin },
      { provide: UserService, useValue: {} },
      { provide: AuthService, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new AdminUserListComponent());
    component.searchTerm = 'tienda@example.com';
    component.loadUsers();
    expect(component.loadError).toBeTruthy();
    expect(component.hasLoaded).toBe(false);

    component.loadUsers();
    expect(admin.getUsers).toHaveBeenLastCalledWith('tienda@example.com', true);
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    expect(component.users).toEqual([]);
  });
});
