import { DestroyRef } from '@angular/core';
import { describe, expect, it, vi } from 'vitest';
import { PanelServerList } from './panel-server-list';

describe('PanelServerList', () => {
  it('debounces search, resets pages and loads the next page', () => {
    vi.useFakeTimers();
    let destroy = () => {};
    const reload = vi.fn();
    const list = new PanelServerList<number>(reload, { onDestroy: (fn: () => void) => { destroy = fn; } } as unknown as DestroyRef);
    try {
      list.setRows(Array.from({ length: 51 }, (_, i) => i));
      expect(list.rows).toHaveLength(50);
      list.next();
      expect(list.page).toBe(1);
      list.search('a');
      list.search('agil');
      expect(list.page).toBe(0);
      vi.advanceTimersByTime(200);
      expect(reload).toHaveBeenCalledTimes(2);
      list.search('cancelado');
      destroy();
      vi.advanceTimersByTime(200);
      expect(reload).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});
