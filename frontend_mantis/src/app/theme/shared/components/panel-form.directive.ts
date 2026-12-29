import { DestroyRef, Directive, HostListener, inject, Input, output } from '@angular/core';
import { AbstractControl, FormArray, FormGroup, FormGroupDirective } from '@angular/forms';
import { ElementRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

export function firstInvalidPath(control: AbstractControl, path: string[] = []): string[] | null {
  if (control.disabled || !control.invalid) return null;
  if (control instanceof FormGroup || control instanceof FormArray) {
    for (const [key, child] of Object.entries(control.controls)) {
      const found = firstInvalidPath(child as AbstractControl, [...path, key]);
      if (found) return found;
    }
    return null;
  }
  return path;
}

@Directive({ selector: 'form[appPanelForm]', standalone: true })
export class PanelFormDirective {
  private readonly form = inject(FormGroupDirective, { self: true });
  private readonly host = inject<ElementRef<HTMLFormElement>>(ElementRef);
  private readonly destroy = inject(DestroyRef);
  @Input() panelWarnOnLeave = false;
  readonly panelInvalid = output<string[]>();

  constructor() {
    this.form.ngSubmit.pipe(takeUntilDestroyed(this.destroy)).subscribe(() => {
      const path = firstInvalidPath(this.form.form);
      if (!path) return;
      this.form.form.markAllAsTouched();
      this.panelInvalid.emit(path);
      // A parent may reveal a tab containing the invalid field before focus moves.
      setTimeout(() => {
        const name = path[path.length - 1];
        const candidates = Array.from(this.host.nativeElement.querySelectorAll<HTMLElement>('[formControlName]'));
        const control = candidates.find(el => el.getAttribute('formControlName') === name && el.getClientRects().length);
        const focusable = control?.matches('input,select,textarea,button') ? control :
          control?.querySelector<HTMLElement>('input,select,textarea,[tabindex]');
        focusable?.focus();
        focusable?.scrollIntoView?.({ block: 'nearest' });
      }, 0);
    });
  }

  @HostListener('window:beforeunload', ['$event']) beforeUnload(event: BeforeUnloadEvent) {
    if (!this.panelWarnOnLeave || !this.form.form.dirty) return;
    event.preventDefault();
    event.returnValue = '';
  }
}
