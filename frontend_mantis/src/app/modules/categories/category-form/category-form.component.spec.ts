import { TestBed } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../../core/services/permission.service';
import { CategoriesModule } from '../categories.module';
import { CategoryService } from '../category.service';
import { CategoryFormComponent } from './category-form.component';

describe('CategoryFormComponent edit safety', () => {
  it('preserves input after a failed save and prevents duplicate writes', async () => {
    const pending = new Subject<unknown>();
    const service = { createCategory: vi.fn().mockReturnValueOnce(pending).mockReturnValueOnce(of({ id: 'qa' })) };
    const navigate = vi.fn();
    await TestBed.configureTestingModule({ imports: [CategoriesModule], providers: [
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null } } } },
      { provide: Router, useValue: { navigate } },
      { provide: CategoryService, useValue: service },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new CategoryFormComponent());
    component.form.patchValue({ name: 'Categoría QA' });
    component.onSubmit();
    component.onSubmit();
    expect(service.createCategory).toHaveBeenCalledTimes(1);
    pending.error(new Error('offline'));
    expect(component.saveError).toBeTruthy();
    expect(component.form.value.name).toBe('Categoría QA');
    component.onSubmit();
    expect(service.createCategory).toHaveBeenCalledTimes(2);
    expect(navigate).toHaveBeenCalledWith(['/categories']);
  });

  it('blocks updating a category when its saved values failed to load', async () => {
    const service = { getCategory: vi.fn().mockReturnValue(throwError(() => new Error('offline'))), updateCategory: vi.fn(), createCategory: vi.fn() };
    await TestBed.configureTestingModule({ imports: [CategoriesModule], providers: [
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } },
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'category-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: CategoryService, useValue: service },
      { provide: PermissionService, useValue: { hasPermission: () => true } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new CategoryFormComponent());
    component.ngOnInit();
    component.onSubmit();

    expect(component.loadError).toBeTruthy();
    expect(component.recordLoaded).toBe(false);
    expect(service.updateCategory).not.toHaveBeenCalled();
  });
});
