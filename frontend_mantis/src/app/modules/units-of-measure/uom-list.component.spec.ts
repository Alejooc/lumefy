import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../core/services/api.service';
import { PermissionService } from '../../core/services/permission.service';
import { UomListComponent } from './uom-list.component';

describe('UomListComponent loading states', () => {
  it('does not report an empty catalog after a failed request and supports retry', async () => {
    const api = { get: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api },
      { provide: PermissionService, useValue: { hasPermission: () => false } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new UomListComponent());
    component.loadUnits();
    expect(component.loadError).toBeTruthy();

    component.loadUnits();
    expect(component.loadError).toBe('');
    expect(component.units).toEqual([]);
  });
});
