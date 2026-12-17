import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { AccessibleDialogDirective } from './accessible-dialog.directive';

@Component({
  standalone: true,
  imports: [AccessibleDialogDirective],
  template: `
    <button id="opener" (click)="open = true">Open</button>
    @if (open) {
      <section role="dialog" tabindex="-1" appAccessibleDialog (closeRequested)="open = false">
        <button id="first">First</button><button id="last">Last</button>
      </section>
    }
  `
})
class DialogHostComponent { open = false; }

describe('AccessibleDialogDirective', () => {
  it('moves focus in, traps Tab, closes on Escape, and restores the opener', async () => {
    const fixture = TestBed.configureTestingModule({ imports: [DialogHostComponent] }).createComponent(DialogHostComponent);
    fixture.detectChanges();
    const opener = fixture.nativeElement.querySelector('#opener') as HTMLButtonElement;
    opener.focus();
    opener.click();
    fixture.detectChanges();
    await Promise.resolve();

    const first = fixture.nativeElement.querySelector('#first') as HTMLButtonElement;
    const last = fixture.nativeElement.querySelector('#last') as HTMLButtonElement;
    expect(document.activeElement).toBe(first);

    first.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true, cancelable: true }));
    expect(document.activeElement).toBe(last);
    last.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(opener);
    fixture.destroy();
  });
});
