import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { PlanService } from '../plan.service';
import { AdminModule } from '../admin.module';
import { CompanyFormComponent } from './company-form.component';

describe('CompanyFormComponent edit safety', () => {
  it('allows editing a company with no optional contact email', async () => {
    TestBed.configureTestingModule({ imports: [AdminModule], providers: [
      { provide: ApiService, useValue: { get: vi.fn(), put: vi.fn(), post: vi.fn() } },
      { provide: PlanService, useValue: { getAllPlans: vi.fn().mockReturnValue(of([])) } },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] });
    await TestBed.compileComponents();
    const component = TestBed.runInInjectionContext(() => new CompanyFormComponent());
    expect(component.companyForm.get('email')?.valid).toBe(true);
  });

  it('does not submit an update when the saved company could not be loaded', async () => {
    const api = { get: vi.fn().mockReturnValue(throwError(() => new Error('offline'))), put: vi.fn(), post: vi.fn() };
    TestBed.configureTestingModule({ imports: [AdminModule], providers: [
      { provide: ApiService, useValue: api },
      { provide: PlanService, useValue: { getAllPlans: vi.fn().mockReturnValue(of([])) } },
      { provide: ActivatedRoute, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } }
    ] });
    await TestBed.compileComponents();

    const component = TestBed.runInInjectionContext(() => new CompanyFormComponent());
    component.companyId = 'company-1';
    component.isEditMode = true;
    component.editRecordLoaded = false;
    component.loadCompany('company-1');
    component.onSubmit();

    expect(component.companyLoadError).toBeTruthy();
    expect(component.editRecordLoaded).toBe(false);
    expect(api.put).not.toHaveBeenCalled();
  });
});
