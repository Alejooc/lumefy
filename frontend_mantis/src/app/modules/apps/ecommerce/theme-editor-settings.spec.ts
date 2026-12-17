import { describe, expect, it } from 'vitest';
import {
  designBackground, designColor, designRadius, designShadow, designText, designWidth,
  embedAlignment, embedHeight, embedWidth
} from './theme-editor-settings';

describe('theme editor settings', () => {
  it('preserves supported design choices and falls back for unknown values', () => {
    expect(designWidth('wide')).toBe('wide');
    expect(designBackground('custom')).toBe('custom');
    expect(designText('inverse')).toBe('inverse');
    expect(designShadow('lifted')).toBe('lifted');
    expect([designWidth(null), designBackground('bad'), designText(1), designShadow('bad')])
      .toEqual(['theme', 'theme', 'theme', 'none']);
    expect(designColor('#aAbBcC', '#FFFFFF')).toBe('#aAbBcC');
    expect(designColor('#aAbBcC', '#FFFFFF', true)).toBe('#AABBCC');
    expect(designColor('red', '#FFFFFF')).toBe('#FFFFFF');
    expect([designRadius(-1), designRadius(100), designRadius('bad')]).toEqual([0, 64, 16]);
  });

  it('bounds embed dimensions and defaults unknown layout settings', () => {
    expect([embedHeight(10), embedHeight(1000), embedHeight('bad')]).toEqual([240, 900, 420]);
    expect(embedWidth('full')).toBe('full');
    expect(embedWidth('bad')).toBe('content');
    expect(embedAlignment('right')).toBe('right');
    expect(embedAlignment('bad')).toBe('center');
  });
});
