import { describe, expect, it } from 'vitest';
import { formatCompanyDate } from './company-date';

describe('formatCompanyDate', () => {
  it('keeps a single instant consistent across UTC and Bogotá, including day changes', () => {
    const instant = '2026-12-18T02:00:01Z';
    expect(formatCompanyDate(instant, 'America/Bogota')).toContain('17 de dic de 2026');
    expect(formatCompanyDate(instant, 'UTC')).toContain('18 de dic de 2026');
    expect(formatCompanyDate(instant, 'America/Bogota')).toContain('9:00:01');
    expect(formatCompanyDate(instant, 'UTC')).toContain('2:00:01');
  });

  it('treats timestamps with an explicit UTC offset as absolute instants', () => {
    expect(formatCompanyDate('2026-12-17T21:00:01-05:00', 'UTC'))
      .toBe(formatCompanyDate('2026-12-18T02:00:01Z', 'UTC'));
  });
});
