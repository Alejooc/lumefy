import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { AdminService } from '../admin.service';
import { CompanyListComponent } from './company-list.component';

describe('CompanyListComponent loading states', () => {
  it('requests the selected page and searches across the platform', () => {
    const api = { get: vi.fn().mockReturnValue(of(Array.from({ length: 51 }, (_, i) => ({ id: String(i), name: 'Empresa ' + i })))) };
    TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api }, { provide: AdminService, useValue: {} },
      { provide: AuthService, useValue: {} }, { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new CompanyListComponent());
    component.loadCompanies();
    expect(component.visibleCompanies.length).toBe(50);
    expect(component.hasNextPage).toBe(true);
    component.nextPage();
    expect(api.get).toHaveBeenLastCalledWith('/admin/companies', { skip: 50, limit: 51, search: undefined });
    component.searchTerm = ' Norte ';
    component.pageIndex = 0;
    component.loadCompanies();
    expect(api.get).toHaveBeenLastCalledWith('/admin/companies', { skip: 0, limit: 51, search: 'Norte' });
  });

  it('shows a retryable failure instead of an empty SaaS company list', () => {
    const api = { get: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api },
      { provide: AdminService, useValue: {} },
      { provide: AuthService, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new CompanyListComponent());

    component.loadCompanies();
    expect(component.loadError).toBeTruthy();
    expect(component.companies).toEqual([]);
    component.loadCompanies();
    expect(component.loadError).toBe('');
    expect(component.companies).toEqual([]);
  });
});
