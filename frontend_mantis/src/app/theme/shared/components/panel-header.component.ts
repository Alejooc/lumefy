import { Component, input } from '@angular/core';

@Component({
  selector: 'app-panel-header',
  standalone: true,
  host: { '[class.panel-header-compact]': 'compact()' },
  template: `
    <header>
      <div>
        <h1>{{ heading() }}</h1>
        @if (description()) { <p>{{ description() }}</p> }
      </div>
      <div class="panel-actions"><ng-content /></div>
    </header>
  `,
  styles: `
    :host { display: block; container-type: inline-size; }
    header { display: flex; align-items: center; gap: 1rem; justify-content: space-between; margin-bottom: 1.5rem; }
    h1 { margin: 0; font-size: clamp(1.375rem, 3cqi, 1.75rem); font-weight: 700; letter-spacing: -.025em; overflow-wrap: anywhere; }
    p { margin: .375rem 0 0; color: var(--bs-secondary-color); max-width: 64ch; }
    .panel-actions { flex-shrink: 0; }
    .panel-actions:empty { display: none; }
    :host(.panel-header-compact) header { margin: .5rem 1rem 0; }
    :host(.panel-header-compact) h1 { font-size: 1.25rem; }
    @container (max-width: 46rem) { header { flex-direction: column; align-items: stretch; } }
  `
})
export class PanelHeaderComponent {
  heading = input.required<string>();
  description = input('');
  compact = input(false);
}
