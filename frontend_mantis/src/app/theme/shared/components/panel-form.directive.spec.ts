import { FormArray, FormControl, FormGroup, Validators } from '@angular/forms';
import { firstInvalidPath } from './panel-form.directive';

describe('firstInvalidPath', () => {
  it('finds the first enabled invalid field in nested forms', () => {
    const form = new FormGroup({
      name: new FormControl('', Validators.required),
      items: new FormArray([new FormGroup({ price: new FormControl(-1, Validators.min(0)) })])
    });
    expect(firstInvalidPath(form)).toEqual(['name']);
    form.controls.name.disable();
    expect(firstInvalidPath(form)).toEqual(['items', '0', 'price']);
    form.controls.items.disable();
    expect(firstInvalidPath(form)).toBeNull();
  });
});
