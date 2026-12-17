import { describe, expect, it } from 'vitest';

import type { SaaSBillingPortfolioItem, SaaSBillingState } from '../admin.service';
import { buildBillingAttentionItems, countBillingAttention } from './admin-dashboard.component';

describe('countBillingAttention', () => {
  it('counts the actionable billing states independently', () => {
    const states: SaaSBillingState[] = ['PENDING', 'PENDING', 'OVERDUE', 'DUE_SOON', 'NO_RECORD', 'PAID'];
    const portfolio = states.map((billing_state, index): SaaSBillingPortfolioItem => ({
      company_id: `company-${index}`,
      company_name: `Empresa ${index}`,
      is_active: true,
      billing_state
    }));

    expect(countBillingAttention(portfolio)).toEqual({ pending: 2, overdue: 1, dueSoon: 1, noRecord: 1 });
  });

  it('returns zero counts for an empty portfolio', () => {
    expect(countBillingAttention([])).toEqual({ pending: 0, overdue: 0, dueSoon: 0, noRecord: 0 });
  });

  it('shows only nonzero attention items in operational priority order', () => {
    const items = buildBillingAttentionItems({ pending: 2, overdue: 0, dueSoon: 1, noRecord: 0 });
    expect(items.map(item => [item.state, item.count])).toEqual([['PENDING', 2], ['DUE_SOON', 1]]);
    expect(buildBillingAttentionItems({ pending: 0, overdue: 0, dueSoon: 0, noRecord: 0 })).toEqual([]);
  });
});
