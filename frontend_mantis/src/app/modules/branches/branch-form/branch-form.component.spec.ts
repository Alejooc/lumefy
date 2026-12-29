import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { BranchFormComponent } from './branch-form.component';

describe('BranchFormComponent edit safety', () => {
  it('protects draft changes and blocks duplicate saves', () => {
    const pending = new Subject<unknown>();
    const api = { post: vi.fn().mockReturnValue(pending) };
    TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new BranchFormComponent());
    component.branchForm.patchValue({ name: 'Sucursal QA' });
    component.branchForm.markAsDirty();
    component.onSubmit(); component.onSubmit();
    expect(component.hasUnsavedChanges()).toBe(true);
    expect(api.post).toHaveBeenCalledTimes(1);
    pending.complete();
  });

  it('does not submit an update if the saved branch could not be loaded', async () => {
    const api = { get: vi.fn().mockReturnValue(throwError(() => new Error('offline'))), put: vi.fn(), post: vi.fn() };
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new BranchFormComponent());
    component.branchId = 'branch-1';
    component.isEditMode = true;
    component.editRecordLoaded = false;
    component.loadBranch('branch-1');
    component.onSubmit();

    expect(component.branchLoadError).toBeTruthy();
    expect(component.editRecordLoaded).toBe(false);
    expect(api.put).not.toHaveBeenCalled();
  });
});
