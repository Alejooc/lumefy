import { Component, EventEmitter, Input, Output } from '@angular/core';
import { PanelActionDirective } from './panel-action.directive';

@Component({
  selector: 'app-panel-pagination',
  standalone: true,
  imports: [PanelActionDirective],
  template: `
    <nav class="panel-pagination" [attr.aria-label]="'Paginación de ' + noun">
      <button type="button" appPanelAction="secondary" [disabled]="busy || page === 0" (click)="previous.emit()">
        <i class="ti ti-chevron-left" aria-hidden="true"></i> Anterior
      </button>
      <span class="small text-muted" aria-live="polite">Página {{ page + 1 }} @if (pageCount) { de {{ pageCount }} } @else { · {{ count }} {{ count === 1 ? singularNoun : noun }} }</span>
      @if (pages.length) {
        <div class="panel-pagination-pages">
          @for (number of pages; track number) {
            <button type="button" appPanelAction="secondary" [disabled]="busy"
              [attr.aria-label]="'Página ' + number" [attr.aria-current]="number === page + 1 ? 'page' : null"
              (click)="pageSelected.emit(number)">{{ number }}</button>
          }
        </div>
      }
      <button type="button" appPanelAction="secondary" [disabled]="busy || !hasNext" (click)="nextPage.emit()">
        Siguiente <i class="ti ti-chevron-right" aria-hidden="true"></i>
      </button>
    </nav>
  `,
  styles: [`
    :host { display:block; min-width:0; }
    .panel-pagination { display:flex; align-items:center; justify-content:space-between; gap:.5rem; margin-top:1rem; flex-wrap:wrap; }
    .panel-pagination span { text-align:center; }
    .panel-pagination-pages { display:flex; gap:.25rem; flex-wrap:wrap; justify-content:center; }
    .panel-pagination-pages [aria-current="page"] { font-weight:700; outline:2px solid currentColor; outline-offset:-2px; }
    @media(max-width:400px) {
      .panel-pagination { display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); }
      .panel-pagination span { grid-column:1 / -1; grid-row:1; }
      .panel-pagination-pages { grid-column:1 / -1; grid-row:2; }
      .panel-pagination > button:first-child { grid-column:1; grid-row:3; }
      .panel-pagination > button:last-child { grid-column:2; grid-row:3; }
      .panel-pagination > button { white-space:nowrap; padding-inline:.25rem; }
      .panel-pagination > button i { display:none; }
    }
  `]
})
export class PanelPaginationComponent {
  @Input() page = 0;
  @Input() count = 0;
  @Input() noun = 'registros';
  @Input() singularNoun = 'registro';
  @Input() hasNext = false;
  @Input() busy = false;
  @Input() pageCount = 0;
  @Input() pages: number[] = [];
  @Output() previous = new EventEmitter<void>();
  @Output() nextPage = new EventEmitter<void>();
  @Output() pageSelected = new EventEmitter<number>();
}
