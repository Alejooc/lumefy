import type { SaaSBillingPortfolioItem, SaaSBillingState } from '../admin.service';

export type BillingPortfolioFilter = SaaSBillingState | 'ALL';

export function filterBillingPortfolio(
  portfolio: SaaSBillingPortfolioItem[],
  filter: BillingPortfolioFilter
): SaaSBillingPortfolioItem[] {
  return filter === 'ALL'
    ? portfolio
    : portfolio.filter((company) => company.billing_state === filter);
}
