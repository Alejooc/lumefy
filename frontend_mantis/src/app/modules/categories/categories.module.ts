import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { PanelFormDirective } from '../../theme/shared/components/panel-form.directive';
import { NgModule } from '@angular/core';
import { CommonModule } from '@angular/common';

import { CategoriesRoutingModule } from './categories-routing.module';

import { SharedModule } from '../../theme/shared/shared.module';
import { CategoryListComponent } from './category-list/category-list.component';
import { CategoryFormComponent } from './category-form/category-form.component';
import { FormsModule, ReactiveFormsModule } from '@angular/forms';

@NgModule({
  declarations: [
    CategoryListComponent,
    CategoryFormComponent
  ],
  imports: [PanelTableDirective, PanelFormDirective,
    CommonModule,
    CategoriesRoutingModule,
    SharedModule,
    FormsModule, ReactiveFormsModule
  ]
})
export class CategoriesModule { }
