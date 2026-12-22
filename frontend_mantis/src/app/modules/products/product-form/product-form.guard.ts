import { CanDeactivateFn } from '@angular/router';
import { ProductFormComponent } from './product-form.component';

export const productFormCanDeactivate: CanDeactivateFn<ProductFormComponent> = (component) =>
  component.canDeactivate();
