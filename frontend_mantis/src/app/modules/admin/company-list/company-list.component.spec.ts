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
  it('filters the platform company portfolio by name, tax id, or contact email', () => {
    TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: { get: vi.fn() } },
      { provide: AdminService, useValue: {} },
      { provide: AuthService, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new CompanyListComponent());
    component.companies = [
      { id: '1', name: 'Mercado Andino', tax_id: '9001', email: 'ventas@example.test' },
      { id: '2', name: 'Tienda Norte', tax_id: '9002', email: 'hola@example.test' }
    ];
    component.searchTerm = ' 9002 ';
    expect(component.visibleCompanies.map(company => company.id)).toEqual(['2']);
    component.searchTerm = 'VENTAS@EXAMPLE.TEST';
    expect(component.visibleCompanies.map(company => company.id)).toEqual(['1']);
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
