import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import { ApiService } from '../../../core/services/api.service';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { ProfileEditComponent } from './profile-edit.component';

describe('ProfileEditComponent', () => {
  function create(put = vi.fn().mockReturnValue(of({})), fetchMe = vi.fn().mockReturnValue(of({}))) {
    const auth = { currentUser: of({ id: 'user-1', full_name: 'Ana QA', email: 'ana@example.test' }),
      fetchMe, logout: vi.fn() };
    const router = { navigate: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: AuthService, useValue: auth }, { provide: ApiService, useValue: { put } },
      { provide: Router, useValue: router }
    ] });
    const component = TestBed.runInInjectionContext(() => new ProfileEditComponent());
    component.ngOnInit();
    return { component, auth, router, put };
  }

  it('keeps edits on failure and retries session refresh without a second write', () => {
    const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true } as never);
    const put = vi.fn().mockReturnValueOnce(throwError(() => ({ status: 503 }))).mockReturnValueOnce(of({}));
    const fetch = vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of({}));
    const { component, router } = create(put, fetch);
    try {
      component.form.patchValue({ full_name: 'Ana nueva' });
      component.onSubmit();
      expect(component.saveError).toBeTruthy();
      expect(component.form.get('full_name')?.value).toBe('Ana nueva');
      component.onSubmit();
      expect(component.refreshError).toBeTruthy();
      component.onSubmit();
      expect(put).toHaveBeenCalledTimes(2);
      component.refreshProfile();
      expect(router.navigate).toHaveBeenCalledWith(['/profile/view']);
    } finally { alert.mockRestore(); }
  });

  it('validates password confirmation and signs out after a password change', async () => {
    const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true } as never);
    const { component, auth, put } = create();
    try {
      component.form.patchValue({ password: 'new-password', confirm_password: 'different' });
      component.onSubmit();
      expect(component.passwordError).toBeTruthy();
      expect(put).not.toHaveBeenCalled();
      component.form.patchValue({ confirm_password: 'new-password' });
      component.onSubmit();
      await Promise.resolve();
      expect(auth.logout).toHaveBeenCalledOnce();
      expect(auth.fetchMe).not.toHaveBeenCalled();
    } finally { alert.mockRestore(); }
  });
});
