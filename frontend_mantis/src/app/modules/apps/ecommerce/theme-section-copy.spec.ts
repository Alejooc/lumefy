import { describe, expect, it } from 'vitest';
import { duplicateThemeSection, moveThemeItem } from './theme-section-copy';

describe('duplicateThemeSection', () => {
  it('copies nested settings and blocks without changing the original', () => {
    const original = { id: 'hero-1', settings: { styles: { color: 'blue' } }, blocks: [{ content: { title: 'Original' } }] };
    const copy = duplicateThemeSection(original, 'hero-2');
    copy.settings.styles.color = 'red';
    copy.blocks[0].content.title = 'Copy';
    expect(copy.id).toBe('hero-2');
    expect(original).toEqual({ id: 'hero-1', settings: { styles: { color: 'blue' } }, blocks: [{ content: { title: 'Original' } }] });
  });
});

describe('moveThemeItem', () => {
  it('moves an item without mutating the original array', () => {
    const original = ['hero', 'products', 'footer'];
    expect(moveThemeItem(original, 1, -1)).toEqual(['products', 'hero', 'footer']);
    expect(original).toEqual(['hero', 'products', 'footer']);
  });

  it('returns null when the index or destination is outside the array', () => {
    const items = ['first', 'last'];
    expect(moveThemeItem(items, 0, -1)).toBeNull();
    expect(moveThemeItem(items, 1, 1)).toBeNull();
    expect(moveThemeItem(items, -1, 1)).toBeNull();
    expect(moveThemeItem(items, 2, -1)).toBeNull();
  });
});
