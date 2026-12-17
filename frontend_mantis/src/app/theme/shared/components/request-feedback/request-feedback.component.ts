import { Component, EventEmitter, Input, Output } from '@angular/core';

@Component({
  selector: 'app-request-feedback',
  standalone: true,
  template: `
    @if (error) {
      <div class="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-2" role="alert">
        <div>
          <strong>{{ error }}</strong>
          @if (detail) { <span class="d-block small">{{ detail }}</span> }
        </div>
        @if (canRetry) {
          <button type="button" class="btn btn-sm btn-outline-danger" (click)="retry.emit()">Reintentar</button>
        }
      </div>
    } @else if (empty) {
      <p class="text-center text-muted py-4" role="status">{{ empty }}</p>
    }
  `,
  styles: [`button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }`]
})
export class RequestFeedbackComponent {
  @Input() error = '';
  @Input() canRetry = true;
  @Input() detail = '';
  @Input() empty = '';
  @Output() retry = new EventEmitter<void>();
}
