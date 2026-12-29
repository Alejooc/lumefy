import { DestroyRef } from '@angular/core';

/** A bounded server page with debounced search. */
export class PanelServerList<T> {
  query = '';
  page = 0;
  readonly pageSize = 50;
  rows: T[] = [];
  hasNext = false;
  revision = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly reload: () => void, destroy: DestroyRef) {
    destroy.onDestroy(() => clearTimeout(this.timer));
  }

  search(value: string): void {
    this.query = value;
    this.page = 0;
    this.revision++;
    clearTimeout(this.timer);
    this.timer = setTimeout(this.reload, 200);
  }

  setRows(rows: T[]): void {
    this.hasNext = rows.length > this.pageSize;
    this.rows = rows.slice(0, this.pageSize);
  }

  previous(): void {
    if (!this.page) return;
    this.page--;
    this.revision++;
    this.reload();
  }

  next(): void {
    if (!this.hasNext) return;
    this.page++;
    this.revision++;
    this.reload();
  }
}
