import { AfterViewInit, Directive, ElementRef, EventEmitter, HostListener, inject, OnDestroy, Output } from '@angular/core';

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]';

@Directive({
  selector: '[appAccessibleDialog]',
  standalone: true
})
export class AccessibleDialogDirective implements AfterViewInit, OnDestroy {
  @Output() closeRequested = new EventEmitter<void>();

  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  ngAfterViewInit(): void {
    queueMicrotask(() => {
      const first = this.focusables()[0];
      (first || this.element.nativeElement).focus();
    });
  }

  ngOnDestroy(): void {
    this.opener?.focus();
  }

  @HostListener('keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.closeRequested.emit();
      return;
    }
    if (event.key !== 'Tab') return;

    const items = this.focusables();
    if (!items.length) {
      event.preventDefault();
      this.element.nativeElement.focus();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !this.element.nativeElement.contains(active))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (active === last || !this.element.nativeElement.contains(active))) {
      event.preventDefault();
      first.focus();
    }
  }

  private focusables(): HTMLElement[] {
    return Array.from(this.element.nativeElement.querySelectorAll<HTMLElement>(FOCUSABLE))
      .filter((item) => item.tabIndex >= 0 && !item.hidden && item.getAttribute('aria-hidden') !== 'true');
  }
}
