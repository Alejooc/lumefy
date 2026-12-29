import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BranchService } from '../../../core/services/branch.service';
import { AuthService } from '../../../core/services/auth.service';
import { InventoryService } from '../inventory.service';
import { InventoryLotsComponent } from './inventory-lots.component';

describe('InventoryLotsComponent loading states', () => {
  it('distinguishes a request failure from an empty lot result and retries', async () => {
    const inventory = { getLots: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: InventoryService, useValue: inventory },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new InventoryLotsComponent());
    component.loadLots();
    expect(component.loadError).toBeTruthy();
    expect(component.hasLoaded).toBe(false);

    component.loadLots();
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    expect(component.lots).toEqual([]);
  });

  it('ignores stale responses after the branch filter changes', async () => {
    const stale = new Subject<never>();
    const inventory = { getLots: vi.fn().mockReturnValueOnce(stale).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: InventoryService, useValue: inventory },
      { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new InventoryLotsComponent());
    component.loadLots();
    component.selectedBranchId = 'branch-2';
    component.loadLots();
    stale.error(new Error('late failure'));
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    expect(inventory.getLots).toHaveBeenLastCalledWith('branch-2', '', 0, 51);
  });
});
