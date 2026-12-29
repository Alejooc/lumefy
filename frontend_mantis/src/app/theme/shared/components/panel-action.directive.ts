import { booleanAttribute, DestroyRef, Directive, ElementRef, HostBinding, inject, Input } from '@angular/core';

export type PanelActionVariant = 'primary' | 'secondary' | 'quiet' | 'danger';

/** Applies the panel action contract to native buttons and links. */
@Directive({
  selector: 'button[appPanelAction], a[appPanelAction]',
  standalone: true,
  host: { class: 'btn panel-action' }
})
export class PanelActionDirective {
  @Input({ alias: 'appPanelAction', required: true }) panelAction: PanelActionVariant = 'secondary';
  @Input() panelActionBusy = false;
  @Input() panelActionDisabled = false;
  @Input({ transform: booleanAttribute }) disabled = false;

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  constructor() {
    const preventUnavailable = (event: Event) => {
      if (this.panelActionBusy || this.panelActionDisabled || this.disabled) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    this.element.nativeElement.addEventListener('click', preventUnavailable, true);
    inject(DestroyRef).onDestroy(() => this.element.nativeElement.removeEventListener('click', preventUnavailable, true));
  }

  @HostBinding('class.btn-primary') get primary() { return this.panelAction === 'primary'; }
  @HostBinding('class.btn-outline-secondary') get secondary() { return this.panelAction === 'secondary'; }
  @HostBinding('class.btn-link') get quiet() { return this.panelAction === 'quiet'; }
  @HostBinding('class.btn-danger') get danger() { return this.panelAction === 'danger'; }
  @HostBinding('attr.aria-busy') get busy() { return this.panelActionBusy ? 'true' : null; }
  @HostBinding('attr.aria-disabled') get unavailable() { return this.panelActionBusy || this.panelActionDisabled || this.disabled ? 'true' : null; }
  @HostBinding('attr.disabled') get disabledAttribute() {
    return this.element.nativeElement.tagName === 'BUTTON' && (this.panelActionBusy || this.panelActionDisabled || this.disabled) ? '' : null;
  }
  @HostBinding('attr.tabindex') get tabIndex() {
    return this.element.nativeElement.tagName === 'A' && (this.panelActionBusy || this.panelActionDisabled || this.disabled) ? '-1' : null;
  }
}
