import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PanelActionDirective } from './panel-action.directive';

@Component({
  standalone: true,
  imports: [PanelActionDirective],
  template: `<button appPanelAction="primary" [panelActionBusy]="busy()" (click)="count = count + 1">Guardar</button>
    <a appPanelAction="danger" href="/test" [panelActionDisabled]="busy()" (click)="count = count + 1">Eliminar</a>`
})
class ActionHost {
  busy = signal(false);
  count = 0;
}

describe('PanelActionDirective', () => {
  it('applies variants and prevents repeated actions while busy', () => {
    const fixture = TestBed.createComponent(ActionHost);
    fixture.detectChanges();
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    const link: HTMLAnchorElement = fixture.nativeElement.querySelector('a');
    expect(button.classList.contains('btn-primary')).toBe(true);
    expect(link.classList.contains('btn-danger')).toBe(true);
    button.click();
    fixture.componentInstance.busy.set(true);
    fixture.detectChanges();
    expect(button.disabled).toBe(true);
    expect(button.getAttribute('aria-busy')).toBe('true');
    expect(link.getAttribute('aria-disabled')).toBe('true');
    expect(link.tabIndex).toBe(-1);
    button.click();
    link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    expect(fixture.componentInstance.count).toBe(1);
    fixture.componentInstance.busy.set(false);
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
    expect(link.hasAttribute('aria-disabled')).toBe(false);
  });
});
