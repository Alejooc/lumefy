import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BranchService } from '../../../core/services/branch.service';
import { BranchListComponent } from './branch-list.component';

describe('BranchListComponent loading states', () => {
  it('shows a retryable error on failure and confirms empty only after success', async () => {
    const service = { getBranchPage: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: BranchService, useValue: service },
      { provide: ChangeDetectorRef, useValue: { markForCheck: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new BranchListComponent());
    component.loadBranches();
    expect(component.loadError).toBeTruthy();

    component.loadBranches();
    expect(component.loadError).toBe('');
    expect(component.list.rows).toEqual([]);
    expect(service.getBranchPage).toHaveBeenCalledWith('', 0, 51);
  });
});
