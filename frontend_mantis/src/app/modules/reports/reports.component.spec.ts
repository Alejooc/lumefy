import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';
import { ReportsModule } from './reports.module';
import { ReportsComponent } from './reports.component';

describe('ReportsComponent loading states', () => {
  it('identifies partial report failures and retries without losing the selected filters or tab', async () => {
    const api = { get: vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of([]))
      .mockReturnValueOnce(of({ total_items: 0, total_value: 0, low_stock_items: 0 }))
      .mockReturnValueOnce(of({ revenue: 0, cost: 0, profit: 0, margin: 0 }))
      .mockReturnValueOnce(of([]))
      .mockReturnValueOnce(of([]))
      .mockReturnValueOnce(of({}))
      .mockReturnValueOnce(of({}))
      .mockReturnValue(of([])) };
    await TestBed.configureTestingModule({
      imports: [ReportsModule],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of(null) } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ReportsComponent());
    component.filterDays = 'custom';
    component.filterStartDate = '2026-09-01';
    component.filterEndDate = '2026-09-30';
    component.filterBranchId = 'branch-42';
    component.activeTab = 'inventario';

    component.loadData();
    expect(component.reportLoadErrors).toEqual(['Evolución de ingresos']);
    expect(component.isLoading).toBe(false);
    expect(component.filterDays).toBe('custom');
    expect(component.filterStartDate).toBe('2026-09-01');
    expect(component.filterEndDate).toBe('2026-09-30');
    expect(component.filterBranchId).toBe('branch-42');
    expect(component.activeTab).toBe('inventario');

    component.applyFilters();
    expect(component.reportLoadErrors).toEqual([]);
    expect(component.isLoading).toBe(false);
    expect(component.filterBranchId).toBe('branch-42');
    expect(component.activeTab).toBe('inventario');
    expect(api.get).toHaveBeenCalledTimes(16);
    expect(api.get).toHaveBeenLastCalledWith('/reports/pos-operations?target_date=2026-09-30&branch_id=branch-42');
  });
});
