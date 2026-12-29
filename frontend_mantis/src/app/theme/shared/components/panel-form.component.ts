import { Component, input } from '@angular/core';

@Component({
  selector: 'app-panel-field',
  standalone: true,
  template: `
    <div class="panel-field">
      <label class="form-label" [for]="controlId()">{{ label() }} @if (required()) { <span aria-hidden="true" class="text-danger">*</span> }</label>
      <ng-content />
      @if (hint()) { <small class="panel-field-hint" [id]="controlId() + '-hint'">{{ hint() }}</small> }
      @if (error()) { <small class="panel-field-error" [id]="controlId() + '-error'" role="alert">{{ error() }}</small> }
    </div>
  `
})
export class PanelFieldComponent {
  controlId = input.required<string>();
  label = input.required<string>();
  hint = input('');
  error = input('');
  required = input(false);
  get describedBy() {
    return [this.hint() ? this.controlId() + '-hint' : '', this.error() ? this.controlId() + '-error' : ''].filter(Boolean).join(' ') || null;
  }
}
