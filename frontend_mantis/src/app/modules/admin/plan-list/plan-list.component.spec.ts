import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PlanService } from '../plan.service';
import { PlanListComponent } from './plan-list.component';

describe('PlanListComponent loading states', () => {
  it('filters plans by name or code and restores the full list when cleared', async () => {
    await TestBed.configureTestingModule({ providers: [
      { provide: PlanService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new PlanListComponent());
    component.plans = [{ id: '1', name: 'Comercio', code: 'PRO' }, { id: '2', name: 'Inicial', code: 'FREE' }] as never;
    component.searchTerm = 'pro';
    expect(component.filteredPlans.map(plan => plan.id)).toEqual(['1']);
    component.searchTerm = 'sin coincidencias';
    expect(component.filteredPlans).toEqual([]);
    component.searchTerm = '';
    expect(component.filteredPlans).toHaveLength(2);
  });
  it('does not present a load failure as an empty plan catalog and supports retry', async () => {
    const service = { getAllPlans: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: PlanService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new PlanListComponent());
    component.loadPlans();
    expect(service.getAllPlans).toHaveBeenCalledWith(true);
    expect(component.loadError).toBeTruthy();
    expect(component.hasLoaded).toBe(false);

    component.loadPlans();
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    expect(component.plans).toEqual([]);
  });
});
