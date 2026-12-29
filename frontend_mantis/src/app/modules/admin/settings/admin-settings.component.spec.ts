import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import Swal from 'sweetalert2';

import { AdminService } from '../admin.service';
import { AdminSettingsComponent } from './admin-settings.component';

describe('AdminSettingsComponent saved configuration safety', () => {
  afterEach(() => vi.restoreAllMocks());

  it('does not save defaults after a failed settings load and enables editing after retry', () => {
    const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true, isDenied: false, isDismissed: false });
    const service = {
      getSettings: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])),
      updateSettings: vi.fn().mockReturnValue(of([]))
    };
    TestBed.configureTestingModule({ providers: [
      { provide: AdminService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new AdminSettingsComponent());

    component.loadSettings();
    expect(service.getSettings).toHaveBeenCalledWith(true);
    expect(component.settingsLoaded).toBe(false);
    expect(component.loadError).toBeTruthy();
    component.onSubmit();
    expect(service.updateSettings).not.toHaveBeenCalled();

    component.loadSettings();
    expect(component.settingsLoaded).toBe(true);
    expect(component.loadError).toBe('');
    component.onSubmit();
    expect(service.updateSettings).toHaveBeenCalledWith(expect.any(Array), true);
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Guardado', html: expect.any(String), icon: 'success', returnFocus: true
    }));
  });
});
