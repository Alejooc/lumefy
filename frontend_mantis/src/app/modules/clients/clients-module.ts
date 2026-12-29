import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ReactiveFormsModule, FormsModule } from '@angular/forms'; // Ensure FormsModule and Reactive are here
import { ClientsRoutingModule } from './clients-routing-module';
import { ClientListComponent } from './client-list/client-list';
import { ClientFormComponent } from './client-form/client-form';
import { ClientService } from './client.service';
import { SharedModule } from '../../theme/shared/shared.module';
import { SkeletonComponent } from '../../theme/shared/components/skeleton/skeleton.component';
import { RequestFeedbackComponent } from '../../theme/shared/components/request-feedback/request-feedback.component';
import { ClientViewComponent } from './client-view/client-view.component';

@NgModule({
  declarations: [
    ClientListComponent,
    ClientFormComponent,
    ClientViewComponent
  ],
  imports: [PanelTableDirective,
    CommonModule,
    ClientsRoutingModule,
    SharedModule,
    ReactiveFormsModule,
    FormsModule,
    SkeletonComponent,
    RequestFeedbackComponent
  ],
  providers: [
    ClientService
  ]
})
export class ClientsModule { }
