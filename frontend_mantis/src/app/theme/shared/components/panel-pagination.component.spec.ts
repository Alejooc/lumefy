import { TestBed } from '@angular/core/testing';
import { PanelPaginationComponent } from './panel-pagination.component';

describe('PanelPaginationComponent', () => {
  it('exposes the current page and emits page and navigation changes', () => {
    const fixture = TestBed.createComponent(PanelPaginationComponent);
    fixture.componentRef.setInput('page', 1);
    fixture.componentRef.setInput('pageCount', 3);
    fixture.componentRef.setInput('pages', [1, 2, 3]);
    fixture.componentRef.setInput('hasNext', true);
    const previous = vi.fn(), next = vi.fn(), selected = vi.fn();
    fixture.componentInstance.previous.subscribe(previous);
    fixture.componentInstance.nextPage.subscribe(next);
    fixture.componentInstance.pageSelected.subscribe(selected);
    fixture.detectChanges();
    const nav: HTMLElement = fixture.nativeElement.querySelector('nav');
    const buttons = Array.from(nav.querySelectorAll('button'));
    expect(nav.getAttribute('aria-label')).toBe('Paginación de registros');
    expect(nav.querySelector('[aria-current="page"]')?.textContent?.trim()).toBe('2');
    buttons[0].click();
    buttons[3].click();
    buttons[4].click();
    expect(previous).toHaveBeenCalledOnce();
    expect(selected).toHaveBeenCalledWith(3);
    expect(next).toHaveBeenCalledOnce();
    fixture.componentRef.setInput('busy', true);
    fixture.detectChanges();
    expect(buttons.every(button => button.disabled)).toBe(true);
  });
});
