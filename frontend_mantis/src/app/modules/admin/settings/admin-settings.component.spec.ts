import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AdminService } from '../admin.service';
import { AdminSettingsComponent } from './admin-settings.component';

vi.mock('sweetalert2', () => ({ default: { fire: vi.fn() } }));

describe('AdminSettingsComponent saved configuration safety', () => {
  it('does not save defaults after a failed settings load and enables editing after retry', () => {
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
  });
});
