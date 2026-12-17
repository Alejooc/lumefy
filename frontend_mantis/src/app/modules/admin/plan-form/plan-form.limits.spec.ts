import { describe, expect, it } from 'vitest';

import { mergePlanLimits } from './plan-form.component';

describe('mergePlanLimits', () => {
  it('updates enforceable quotas without discarding legacy or future limit keys', () => {
    const existing = {
      users: 5,
      products: 250,
      branches: 3,
      storefronts: 2,
      apps: 4,
      storage: '10GB',
      custom_feature: { enabled: true }
    };

    expect(mergePlanLimits(existing, {
      users: 8,
      products: 500,
      branches: 4,
      storefronts: 3,
      apps: 6
    })).toEqual({
      users: 8,
      products: 500,
      branches: 4,
      storefronts: 3,
      apps: 6,
      storage: '10GB',
      custom_feature: { enabled: true }
    });
  });

  it('uses null for an unlimited quota and preserves unrelated limits', () => {
    expect(mergePlanLimits({ storage: '1TB' }, {
      users: null,
      products: '',
      branches: 2,
      storefronts: undefined,
      apps: 0
    })).toEqual({
      storage: '1TB',
      users: null,
      products: null,
      branches: 2,
      storefronts: null,
      apps: 0
    });
  });
});
