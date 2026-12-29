import { Directive } from '@angular/core';

@Directive({ selector: '[appPanelToolbar]', standalone: true, host: { class: 'panel-toolbar' } })
export class PanelToolbarDirective {}

@Directive({ selector: '[appPanelFormActions]', standalone: true, host: { class: 'panel-form-actions panel-actions' } })
export class PanelFormActionsDirective {}

@Directive({ selector: '[appPanelSection]', standalone: true, host: { class: 'panel-section' } })
export class PanelSectionDirective {}
