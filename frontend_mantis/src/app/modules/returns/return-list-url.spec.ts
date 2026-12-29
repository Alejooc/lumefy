import { describe, expect, it } from 'vitest';
import { returnListUrl } from './return-list-url';

describe('returnListUrl', () => {
  it('keeps local filters and rejects other destinations', () => {
    expect(returnListUrl('/returns?search=QA&page=1')).toBe('/returns?search=QA&page=1');
    for (const value of ['https://example.test/returns', '//example.test/returns', '/sales', null])
      expect(returnListUrl(value)).toBe('/returns');
  });
});
