import { ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { ExportService } from '../../../core/services/export.service';
import { PermissionService } from '../../../core/services/permission.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { ProductsModule } from '../products.module';
import { ProductListComponent } from './product-list.component';

describe('ProductListComponent loading states', () => {
  it('debounces typed searches and invalidates old results and selections immediately', async () => {
    vi.useFakeTimers();
    try {
      const old = new Subject<unknown>();
      const api = { get: vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(of({
        items: [], total: 0, page: 1, page_size: 50, total_pages: 0
      })) };
      await TestBed.configureTestingModule({ imports: [ProductsModule], providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: SweetAlertService, useValue: {} },
        { provide: ExportService, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: Router, useValue: { navigate: vi.fn() } }
      ] }).compileComponents();
      const component = TestBed.runInInjectionContext(() => new ProductListComponent());
      component.loadProducts();
      component.selectedProductIds.add('old');
      component.searchQuery = 'c';
      component.onSearchInput();
      component.searchQuery = 'café';
      component.onSearchInput();
      old.next({ items: [{ id: 'old' }], total: 1, page: 1, total_pages: 1 });
      expect(component.products).toEqual([]);
      expect(component.selectedProductIds.size).toBe(0);
      vi.advanceTimersByTime(300);
      expect(api.get).toHaveBeenCalledTimes(2);
      expect(api.get).toHaveBeenLastCalledWith('/products/paged', { page: 1, page_size: 50, search: 'café' });
      component.ngOnDestroy();
    } finally { vi.useRealTimers(); }
  });
  it('restores the searched page and archive state from the URL for the product form return path', async () => {
    const route = { snapshot: { queryParamMap: { get: (key: string) => ({ search: 'SKU-último', page: '3', page_size: '25', archived: 'true' } as Record<string, string>)[key] || null } } };
    const router = { navigate: vi.fn() };
    const api = {
      get: vi.fn().mockReturnValue(of({ items: [], total: 0, total_catalog: 4, page: 3, page_size: 25, total_pages: 3 }))
    };
    await TestBed.configureTestingModule({
      imports: [ProductsModule],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: SweetAlertService, useValue: {} },
        { provide: ExportService, useValue: {} },
        { provide: ActivatedRoute, useValue: route },
        { provide: Router, useValue: router }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(ProductListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(api.get).toHaveBeenCalledWith('/products/paged', {
      page: 3, page_size: 25, search: 'SKU-último', archived_only: 'true'
    });
    expect(fixture.componentInstance.catalogReturnParams).toEqual({
      search: 'SKU-último', page: 3, page_size: 25, archived: 'true'
    });
  });

  it('archives selected products reversibly through the inventory permission path', async () => {
    const api = {
      get: vi.fn().mockReturnValue(of({ items: [], total: 0, page: 1, total_pages: 0 })),
      post: vi.fn().mockReturnValue(of({ archived: 1, not_found: [] }))
    };
    const swal = { confirm: vi.fn().mockResolvedValue({ isConfirmed: true }), success: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [ProductsModule],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: SweetAlertService, useValue: swal },
        { provide: ExportService, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: Router, useValue: { navigate: vi.fn() } }
      ]
    }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new ProductListComponent());
    component.selectedProductIds.add('product-1');
    component.archiveSelected();
    await Promise.resolve();
    expect(api.post).toHaveBeenCalledWith('/products/bulk-archive', { product_ids: ['product-1'] });
    expect(swal.success).toHaveBeenCalledWith('Productos archivados', '1 producto(s) archivado(s).');
    expect(component.selectedProductIds.size).toBe(0);
  });

  it('ignores older searches after a newer catalog request', async () => {
    const first = new Subject<unknown>();
    const second = new Subject<unknown>();
    const api = { get: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second) };
    await TestBed.configureTestingModule({
      imports: [ProductsModule],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: SweetAlertService, useValue: {} },
        { provide: ExportService, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: Router, useValue: { navigate: vi.fn() } }
      ]
    }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new ProductListComponent());
    component.searchQuery = 'anterior';
    component.loadProducts();
    component.searchQuery = 'actual';
    component.loadProducts();
    second.next({ items: [{ id: 'actual' }], total: 1, page: 1, total_pages: 1 });
    first.next({ items: [{ id: 'anterior' }], total: 1, page: 1, total_pages: 1 });
    first.error(new Error('respuesta antigua'));
    expect(component.products[0].id).toBe('actual');
    expect(component.loadError).toBe(false);
    expect(component.isLoading).toBe(false);
  });

  it('keeps the active catalog context on failure and retries that same request', async () => {
    const api = {
      get: vi.fn()
        .mockReturnValueOnce(throwError(() => new Error('offline')))
        .mockReturnValueOnce(of({ items: [], total: 0, total_catalog: 7, page: 3, page_size: 25, total_pages: 0 }))
    };
    await TestBed.configureTestingModule({
      imports: [ProductsModule],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: SweetAlertService, useValue: {} },
        { provide: ExportService, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: Router, useValue: { navigate: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ProductListComponent());
    component.searchQuery = 'café';
    component.page = 3;
    component.pageSize = 25;
    component.showArchived = true;
    component.products = [{ id: 'existing', name: 'Producto previo' } as never];

    component.loadProducts();
    expect(component.loadError).toBe(true);
    expect(component.products[0].id).toBe('existing');
    expect(component.searchQuery).toBe('café');
    expect(component.page).toBe(3);
    expect(component.showArchived).toBe(true);

    component.loadProducts();
    expect(api.get).toHaveBeenLastCalledWith('/products/paged', {
      page: 3,
      page_size: 25,
      search: 'café',
      archived_only: 'true'
    });
    expect(component.loadError).toBe(false);
    expect(component.products).toEqual([]);
  });

  it('does not offer catalog mutations to a read-only product role', async () => {
    const api = {
      get: vi.fn().mockReturnValue(of({ items: [], total: 0, total_catalog: 0, page: 1, page_size: 50, total_pages: 0 }))
    };
    await TestBed.configureTestingModule({
      imports: [ProductsModule],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: PermissionService, useValue: { hasPermission: (permission: string) => permission === 'view_products' } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: SweetAlertService, useValue: {} },
        { provide: ExportService, useValue: {} },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
        { provide: Router, useValue: { navigate: vi.fn() } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(ProductListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Nuevo producto');
    expect(fixture.nativeElement.textContent).not.toContain('Crear primer producto');
    expect(fixture.nativeElement.textContent).not.toContain('Importar catálogo');
    expect(fixture.nativeElement.textContent).toContain('Solicita a un usuario con permiso de inventario');
    expect(fixture.nativeElement.textContent).not.toContain('Empieza creando tu primer producto');
  });
});
