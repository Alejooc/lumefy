import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { Subject } from 'rxjs';
import { PriceListService } from '../../../core/services/pricelist.service';
import { ProductService } from '../../../core/services/product.service';
import { IntegrationService } from '../../../core/services/integration.service';
import { PriceListFormComponent } from './pricelist-form.component';

describe('PriceListFormComponent', () => {
  it('sends initial prices and supplier rules in one request and prevents double submission', () => {
    const pending = new Subject<unknown>();
    const create = vi.fn(() => pending);
    TestBed.configureTestingModule({ providers: [
      { provide: PriceListService, useValue: { createPriceList: create } },
      { provide: ProductService, useValue: {} },
      { provide: IntegrationService, useValue: {} },
      { provide: Router, useValue: {} },
      { provide: ActivatedRoute, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new PriceListFormComponent());
    component.priceListForm.patchValue({ name: 'Lista QA' });
    component.addItem();
    component.items.at(0).patchValue({ product_id: 'product-qa', price: 0, min_quantity: 2 });
    component.addSourceRule();
    component.sourceRules[0].source_id = 'source-qa';
    component.onSubmit();
    component.onSubmit();
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(expect.objectContaining({
      items: [{ product_id: 'product-qa', variant_id: null, min_quantity: 2, price: 0 }],
      source_rules: [expect.objectContaining({ source_id: 'source-qa' })]
    }));
    expect(component.hasUnsavedChanges()).toBe(true);
    pending.complete();
  });
});
