import { describe, expect, it } from 'vitest';

import type { SaaSBillingPortfolioItem, SaaSBillingState } from '../admin.service';
import { filterBillingPortfolio } from './billing-portfolio.utils';

describe('filterBillingPortfolio', () => {
  const states: SaaSBillingState[] = ['PENDING', 'OVERDUE', 'DUE_SOON', 'NO_RECORD', 'PAID'];
  const portfolio = states.map((billing_state, index): SaaSBillingPortfolioItem => ({
    company_id: `company-${index}`,
    company_name: `Empresa ${index}`,
    is_active: true,
    billing_state
  }));

  it('preserves all companies when no state filter is selected', () => {
    expect(filterBillingPortfolio(portfolio, 'ALL')).toEqual(portfolio);
  });

  it('returns only companies matching a dashboard state filter', () => {
    expect(filterBillingPortfolio(portfolio, 'OVERDUE').map((company) => company.billing_state)).toEqual(['OVERDUE']);
  });
});
