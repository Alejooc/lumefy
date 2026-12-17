import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BranchService } from '../../../core/services/branch.service';
import { BranchListComponent } from './branch-list.component';

describe('BranchListComponent loading states', () => {
  it('shows a retryable error on failure and confirms empty only after success', async () => {
    const service = { getBranches: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: BranchService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new BranchListComponent());
    component.loadBranches();
    expect(component.loadError).toBeTruthy();
    expect(component.hasLoaded).toBe(false);

    component.loadBranches();
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    expect(component.branches).toEqual([]);
  });
});
