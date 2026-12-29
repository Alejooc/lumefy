/** Search and paginate a locally loaded list without changing its source. */
export class PanelLocalList<T> {
  query = '';
  page = 0;
  readonly pageSize = 50;
  rows: T[] = [];
  count = 0;
  private items: T[] = [];

  constructor(private readonly searchableText: (item: T) => string) {}

  setItems(items: T[]) { this.items = items; this.refresh(); }
  search(query: string) { this.query = query; this.page = 0; this.refresh(); }
  previous() { if (this.page > 0) { this.page--; this.refresh(); } }
  next() { if (this.hasNext) { this.page++; this.refresh(); } }
  get hasNext() { return (this.page + 1) * this.pageSize < this.count; }

  private refresh() {
    const normalize = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es');
    const query = normalize(this.query.trim());
    const filtered = query ? this.items.filter(item => normalize(this.searchableText(item)).includes(query)) : this.items;
    this.count = filtered.length;
    this.page = Math.min(this.page, Math.max(0, Math.ceil(this.count / this.pageSize) - 1));
    this.rows = filtered.slice(this.page * this.pageSize, (this.page + 1) * this.pageSize);
  }
}
