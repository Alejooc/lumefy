import { describe, expect, it } from 'vitest';

import { PermissionGuard } from '../../core/permission.guard';
import { routes } from './ecommerce.routes';

describe('ecommerce route capability contract', () => {
  const children = routes[0].children ?? [];

  it.each([
    ['store', 'manage_storefront'],
    ['settings', 'manage_storefront'],
    ['logistics', 'manage_storefront'],
    ['branding', 'manage_storefront_content'],
    ['collections', 'manage_storefront_content'],
    ['products', 'manage_storefront_content'],
    ['navigation', 'manage_storefront_content'],
    ['seo', 'manage_storefront_content'],
    ['design', 'manage_storefront_content'],
    ['design/search', 'manage_storefront_content'],
    ['checkout', 'manage_storefront_payments'],
    ['payments', 'manage_storefront_payments'],
    ['coupons', 'manage_storefront_promotions'],
    ['promotions', 'manage_storefront_promotions']
  ])('%s requires %s even on direct navigation', (path, requiredPermission) => {
    const route = children.find((candidate) => candidate.path === path);

    expect(route?.canActivate).toContain(PermissionGuard);
    expect(route?.data?.['requiredPermission']).toBe(requiredPermission);
  });

  it('keeps the search template selector while applying its content permission', () => {
    const route = children.find((candidate) => candidate.path === 'design/search');

    expect(route?.data).toEqual({ requiredPermission: 'manage_storefront_content', templateKey: 'search' });
  });
});
