import { describe, expect, it } from 'vitest';
import { PanelLocalList } from './panel-local-list';

describe('PanelLocalList', () => {
  it('searches without accents, resets pages and clamps after deletion', () => {
    const list = new PanelLocalList<string>(item => item);
    const items = Array.from({ length: 102 }, (_, i) => 'Marca ' + i);
    list.setItems(items);
    list.next(); list.next();
    expect(list.rows).toHaveLength(2);
    list.setItems(items.slice(0, 49));
    expect(list.page).toBe(0);
    list.setItems(['Diseño', 'Otro']);
    list.search('diseno');
    expect(list.rows).toEqual(['Diseño']);
    list.search('');
    expect(list.count).toBe(2);
  });
});
