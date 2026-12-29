import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../core/services/api.service';
import { PermissionService } from '../../core/services/permission.service';
import { BrandListComponent } from './brand-list.component';

describe('BrandListComponent loading states', () => {
  it('distinguishes a failed request from a successful empty list and allows retry', async () => {
    const api = { get: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api },
      { provide: PermissionService, useValue: { hasPermission: () => false } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new BrandListComponent());
    component.loadBrands();
    expect(component.loadError).toBeTruthy();
    expect(component.loading).toBe(false);

    component.loadBrands();
    expect(component.loadError).toBe('');
    expect(component.brands).toEqual([]);
    expect(component.loading).toBe(false);
  });
});
