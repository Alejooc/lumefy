import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

// project import
import { CardComponent } from './components/card/card.component';
import { RequestFeedbackComponent } from './components/request-feedback/request-feedback.component';
import { PanelHeaderComponent } from './components/panel-header.component';
import { PanelFormActionsDirective, PanelSectionDirective, PanelToolbarDirective } from './components/panel-layout.directives';
import { PanelActionDirective } from './components/panel-action.directive';
import { PanelFieldComponent } from './components/panel-form.component';
import { PanelPaginationComponent } from './components/panel-pagination.component';
import { PanelFormDirective } from './components/panel-form.directive';

// third party
import { NgScrollbarModule } from 'ngx-scrollbar';
import { IconDirective } from '@ant-design/icons-angular';
import { NgSelectModule } from '@ng-select/ng-select';

// bootstrap import
import {
  NgbDropdownModule,
  NgbNavModule,
  NgbTooltipModule,
  NgbModule,
  NgbAccordionModule,
  NgbCollapseModule,
  NgbDatepickerModule
} from '@ng-bootstrap/ng-bootstrap';

import { HasPermissionDirective } from './directives/has-permission.directive';

import { RouterModule } from '@angular/router';

@NgModule({
  declarations: [],
  imports: [
    PanelHeaderComponent, PanelFormActionsDirective, PanelSectionDirective, PanelToolbarDirective, PanelActionDirective, PanelFieldComponent, PanelFormDirective, PanelPaginationComponent,
    RouterModule,
    HasPermissionDirective,
    CommonModule,
    NgbDropdownModule,
    NgbNavModule,
    NgbTooltipModule,
    NgbModule,
    NgbAccordionModule,
    NgbCollapseModule,
    NgbDatepickerModule,
    NgScrollbarModule,
    FormsModule,
    ReactiveFormsModule,
    CardComponent,
    RequestFeedbackComponent,
    NgSelectModule,
    IconDirective
  ],
  exports: [
    PanelHeaderComponent, PanelFormActionsDirective, PanelSectionDirective, PanelToolbarDirective, PanelActionDirective, PanelFieldComponent, PanelFormDirective, PanelPaginationComponent,
    RouterModule,
    CommonModule,
    NgbDropdownModule,
    NgbNavModule,
    NgbTooltipModule,
    NgbModule,
    NgbAccordionModule,
    NgbCollapseModule,
    NgbDatepickerModule,
    NgScrollbarModule,
    NgSelectModule,
    FormsModule,
    ReactiveFormsModule,
    CardComponent,
    RequestFeedbackComponent,
    IconDirective,
    HasPermissionDirective
  ]
})
export class SharedModule { }
