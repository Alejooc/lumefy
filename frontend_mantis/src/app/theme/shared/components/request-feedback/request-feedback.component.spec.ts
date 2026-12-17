import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { RequestFeedbackComponent } from './request-feedback.component';

describe('RequestFeedbackComponent', () => {
  it('announces the error and emits a retry from a keyboard-accessible button', async () => {
    await TestBed.configureTestingModule({ imports: [RequestFeedbackComponent] }).compileComponents();
    const fixture = TestBed.createComponent(RequestFeedbackComponent);
    const retry = vi.fn();
    fixture.componentInstance.retry.subscribe(retry);
    fixture.componentRef.setInput('error', 'No pudimos cargar.');
    fixture.componentRef.setInput('detail', 'La búsqueda se conserva.');
    fixture.detectChanges();
    const alert: HTMLElement = fixture.nativeElement.querySelector('[role="alert"]');
    expect(alert.textContent).toContain('La búsqueda se conserva.');
    const button: HTMLButtonElement = alert.querySelector('button')!;
    expect(button.type).toBe('button');
    button.click();
    expect(retry).toHaveBeenCalledOnce();
    fixture.componentRef.setInput('canRetry', false);
    fixture.detectChanges();
    expect(alert.querySelector('button')).toBeNull();
    fixture.componentRef.setInput('error', '');
    fixture.componentRef.setInput('empty', 'Sin resultados');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain('Sin resultados');
  });
});
