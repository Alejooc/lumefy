import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AdminService } from '../admin.service';
import { PlanService } from '../plan.service';
import { AdminBillingComponent } from './admin-billing.component';

describe('AdminBillingComponent portfolio loading', () => {
  const company = {
    company_id: 'tenant-1',
    company_name: 'Tienda de prueba',
    is_active: true,
    billing_state: 'PENDING' as const
  };

  async function createComponent(getBillingPortfolio: ReturnType<typeof vi.fn>,
    getCompanyBillingRecords = vi.fn().mockReturnValue(of([]))) {
    const adminService = { getBillingPortfolio, getCompanyBillingRecords };
    const planService = { getAllPlans: vi.fn().mockReturnValue(of([])) };
    await TestBed.configureTestingModule({
      providers: [
        { provide: AdminService, useValue: adminService },
        { provide: PlanService, useValue: planService },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } }
      ]
    }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new AdminBillingComponent());
    component.ngOnInit();
    return component;
  }

  it('shows a retryable failure instead of presenting a failed first load as empty', async () => {
    const component = await createComponent(vi.fn().mockReturnValue(throwError(() => new Error('offline'))));

    expect(component.portfolioLoadFailed).toBe(true);
    expect(component.portfolio).toEqual([]);
    expect(component.loading).toBe(false);
  });

  it('preserves the last good portfolio when a refresh fails', async () => {
    const getBillingPortfolio = vi.fn()
      .mockReturnValueOnce(of([company]))
      .mockReturnValueOnce(throwError(() => new Error('offline')));
    const component = await createComponent(getBillingPortfolio);

    component.loadPortfolio();

    expect(component.portfolioLoadFailed).toBe(true);
    expect(component.portfolio).toEqual([company]);
    expect(component.filteredPortfolio).toEqual([company]);
  });

  it('ignores an older company history after switching companies', async () => {
    const first = new Subject<unknown[]>();
    const second = new Subject<unknown[]>();
    const history = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    const component = await createComponent(vi.fn().mockReturnValue(of([])), history);
    const other = { ...company, company_id: 'tenant-2', company_name: 'Otra tienda' };
    component.loadCompanyHistory(company);
    component.loadCompanyHistory(other);
    second.next([{ id: 'second' }]);
    first.next([{ id: 'first' }]);
    expect(component.historyCompany).toEqual(other);
    expect(component.historyRecords).toEqual([{ id: 'second' }]);
  });

  it('explains why a zero-value pending charge cannot be registered', async () => {
    const component = await createComponent(vi.fn().mockReturnValue(of([])));
    component.form = {
      ...component.form,
      company_id: company.company_id,
      plan_code: 'FREE',
      period_start: '2026-12-17T00:00',
      period_end: '2027-01-16T00:00',
      amount: 0
    };

    component.saveRecord();

    expect(component.errorMessage).toBe('El importe debe ser mayor que cero.');
    expect(component.saving).toBe(false);
  });
});
