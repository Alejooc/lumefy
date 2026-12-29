import { describe, expect, it } from 'vitest';
import { salesReturnUrl } from './sales-return-url';

describe('salesReturnUrl', () => {
  it('restores the sales list with filters and page', () => {
    expect(salesReturnUrl('/sales?status=QUOTE&page=2')).toBe('/sales?status=QUOTE&page=2');
  });

  it('allows returning to the originating client', () => {
    expect(salesReturnUrl('/clients/view/client-123?tab=sales')).toBe('/clients/view/client-123?tab=sales');
    expect(salesReturnUrl('/clients/view/../admin')).toBe('/sales');
  });
  it('rejects external and unrelated destinations', () => {
    for (const value of ['https://example.test', '//example.test', '/sales/other', '/sales?x=\n']) {
      expect(salesReturnUrl(value)).toBe('/sales');
    }
  });
});
