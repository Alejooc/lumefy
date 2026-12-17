import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BranchService } from '../../../core/services/branch.service';
import { SaleService } from '../../../core/services/sale.service';
import { ProductService } from '../../../core/services/product.service';
import { ClientService } from '../../clients/client.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { SalesFormComponent } from './sales-form.component';

describe('SalesFormComponent catalog readiness', () => {
  it('blocks order submission after a required catalog fails and allows retry after recovery', () => {
    const products = { getProducts: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([{ id: 'p1', name: 'Producto', price: 10 }])) };
    const branches = { getBranches: vi.fn().mockReturnValue(of([{ id: 'b1', name: 'Sucursal' }])) };
    const clients = { getClients: vi.fn().mockReturnValue(of([])) };
    const saleService = { createSale: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: products },
      { provide: BranchService, useValue: branches },
      { provide: ClientService, useValue: clients },
      { provide: SaleService, useValue: saleService },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: { url: '/sales/create', navigate: vi.fn() } },
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => null }) } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());
    expect(component.currencyCode).toBe('COP');

    component.loadDependencies();
    expect(component.catalogsLoaded).toBe(false);
    expect(component.catalogErrors).toContain('No se pudo cargar el catálogo de productos.');
    component.onSubmit();
    expect(saleService.createSale).not.toHaveBeenCalled();

    component.loadDependencies();
    expect(component.catalogsLoaded).toBe(true);
    expect(component.catalogErrors).toEqual([]);
    expect(component.branches).toHaveLength(1);
  });

  it('does not request clients or block a sale when the role cannot view them', () => {
    const products = { getProducts: vi.fn().mockReturnValue(of([{ id: 'p1', name: 'Producto', price: 10 }])) };
    const branches = { getBranches: vi.fn().mockReturnValue(of([{ id: 'b1', name: 'Sucursal' }])) };
    const clients = { getClients: vi.fn().mockReturnValue(throwError(() => new Error('forbidden'))) };
    TestBed.configureTestingModule({ providers: [
      { provide: ProductService, useValue: products },
      { provide: BranchService, useValue: branches },
      { provide: ClientService, useValue: clients },
      { provide: SaleService, useValue: { createSale: vi.fn() } },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: PermissionService, useValue: { hasPermission: () => false } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: Router, useValue: { url: '/sales/order', navigate: vi.fn() } },
      { provide: ActivatedRoute, useValue: { paramMap: of({ get: () => null }) } }
    ] });
    const component = TestBed.runInInjectionContext(() => new SalesFormComponent());

    component.loadDependencies();

    expect(component.catalogsLoaded).toBe(true);
    expect(component.catalogErrors).toEqual([]);
    expect(clients.getClients).not.toHaveBeenCalled();
    expect(component.clients).toEqual([]);
    expect(component.clientCatalogError).toBe('');
    expect(component.canManageClients).toBe(false);
  });
});
