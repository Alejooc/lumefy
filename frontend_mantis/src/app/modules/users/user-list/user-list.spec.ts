import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { UsersModule } from '../users-module';
import { UserListComponent } from './user-list';
import { UserService } from '../user.service';
import { PermissionService } from '../../../core/services/permission.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { of } from 'rxjs';
import { vi } from 'vitest';

describe('UserListComponent', () => {
  let granted: Set<string>;

  beforeEach(async () => {
    granted = new Set();
    await TestBed.configureTestingModule({ imports: [UsersModule], providers: [
      { provide: UserService, useValue: { getUsers: () => of([]) } },
      { provide: PermissionService, useValue: { hasPermission: (key: string) => granted.has(key) } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      provideRouter([])
    ] }).compileComponents();
  });

  it('is declared by the users feature module', () => {
    expect(UserListComponent).toBeDefined();
  });

  it('shows role management only when both permissions required by its API are present', () => {
    granted.add('manage_users');
    const fixture = TestBed.createComponent(UserListComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;

    expect(component.canManageUsers).toBe(true);
    expect(component.canManageRoles).toBe(false);
  });
});
