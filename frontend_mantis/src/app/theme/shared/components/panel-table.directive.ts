import { AfterViewInit, DestroyRef, Directive, ElementRef, inject, Input, Renderer2 } from '@angular/core';

/** Keeps native table semantics and makes overflowing tables keyboard accessible. */
@Directive({
  selector: 'table[appPanelTable]',
  standalone: true,
  host: { class: 'panel-data-table' }
})
export class PanelTableDirective implements AfterViewInit {
  @Input() appPanelTable = '';
  private readonly table = inject<ElementRef<HTMLTableElement>>(ElementRef).nativeElement;
  private readonly renderer = inject(Renderer2);
  private readonly destroy = inject(DestroyRef);

  ngAfterViewInit() {
    const region = this.table.parentElement?.closest<HTMLElement>('.table-responsive');
    const original = region ? ['tabindex', 'role', 'aria-label'].map(key => [key, region.getAttribute(key)] as const) : [];
    const name = this.appPanelTable || this.table.caption?.textContent?.trim() ||
      this.table.closest('.card')?.querySelector('.card-header h2,.card-header h3,.card-header h4,.card-header h5,.card-header h6')?.textContent?.trim() ||
      document.querySelector('.page-wrapper app-panel-header h1')?.textContent?.trim() || 'Resultados';
    if (!this.table.caption && !this.table.hasAttribute('aria-label') && !this.table.hasAttribute('aria-labelledby')) {
      this.renderer.setAttribute(this.table, 'aria-label', name);
    }
    const update = () => {
      for (const header of Array.from(this.table.querySelectorAll('thead th:not([scope])'))) this.renderer.setAttribute(header, 'scope', 'col');
      if (!region) return;
      const overflowing = region.scrollWidth > region.clientWidth + 1;
      if (overflowing) {
        this.renderer.setAttribute(region, 'tabindex', '0');
        this.renderer.setAttribute(region, 'role', 'region');
        this.renderer.setAttribute(region, 'aria-label', name + ', desplazamiento horizontal');
      } else {
        for (const [attr, value] of original) {
          if (value === null) this.renderer.removeAttribute(region, attr);
          else this.renderer.setAttribute(region, attr, value);
        }
      }
    };
    update();
    const mutation = new MutationObserver(update);
    mutation.observe(this.table, { childList: true, subtree: true });
    const resize = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update);
    if (region) resize?.observe(region);
    resize?.observe(this.table);
    this.destroy.onDestroy(() => { mutation.disconnect(); resize?.disconnect(); });
  }
}
