import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../../core/services/permission.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { CategoryService } from '../category.service';
import { CategoryListComponent } from './category-list.component';
import { CategoriesModule } from '../categories.module';

describe('CategoryListComponent permissions', () => {
  it('keeps category mutations hidden and blocked for product readers', async () => {
    const confirmDelete = vi.fn();
    const deleteCategory = vi.fn();
    await TestBed.configureTestingModule({
      imports: [CategoriesModule],
      providers: [
        provideRouter([]),
        { provide: CategoryService, useValue: { getCategories: vi.fn().mockReturnValue(of([{ id: 'cat-1', name: 'Test' }])), deleteCategory } },
        { provide: PermissionService, useValue: { hasPermission: vi.fn().mockReturnValue(false) } },
        { provide: SweetAlertService, useValue: { confirmDelete, success: vi.fn(), error: vi.fn() } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(CategoryListComponent);
    fixture.detectChanges();
    fixture.componentInstance.deleteCategory({ id: 'cat-1', name: 'Test' });
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Nueva categoría');
    expect(fixture.nativeElement.querySelector('a[href="/categories/edit/cat-1"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('button .ti-trash')).toBeNull();
    expect(confirmDelete).not.toHaveBeenCalled();
    expect(deleteCategory).not.toHaveBeenCalled();
  });

  it('shows a retryable load error instead of presenting a failed request as an empty catalog', async () => {
    const getCategories = vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([]));
    await TestBed.configureTestingModule({
      imports: [CategoriesModule],
      providers: [
        provideRouter([]),
        { provide: CategoryService, useValue: { getCategories, deleteCategory: vi.fn() } },
        { provide: PermissionService, useValue: { hasPermission: vi.fn().mockReturnValue(false) } },
        { provide: SweetAlertService, useValue: { confirmDelete: vi.fn(), success: vi.fn(), error: vi.fn() } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(CategoryListComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.loadError).toBeTruthy();
    expect(fixture.nativeElement.textContent).toContain('No se pudieron cargar las categorías.');
    expect(fixture.nativeElement.textContent).not.toContain('No hay categorías registradas.');

    fixture.componentInstance.loadCategories();
    fixture.detectChanges();
    expect(fixture.componentInstance.loadError).toBe('');
    expect(fixture.nativeElement.textContent).toContain('No hay categorías registradas.');
  });
});
