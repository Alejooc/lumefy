import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import Swal from 'sweetalert2';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';
import { CategoryService } from '../../categories/category.service';
import { ProductFormComponent } from './product-form.component';

describe('ProductFormComponent recovery', () => {
  const api = {
    get: vi.fn((path?: string) => path ? of({}) : of([])),
    post: vi.fn(() => of({})),
    put: vi.fn(() => of({})),
    patch: vi.fn(() => of({})),
    delete: vi.fn(() => of({}))
  };
  const router = { navigate: vi.fn() };
  const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: false } as never);

  beforeEach(async () => {
    api.get.mockReset().mockReturnValue(of([]));
    api.post.mockReset().mockReturnValue(of({}));
    api.put.mockReset().mockReturnValue(of({}));
    api.delete.mockReset().mockReturnValue(of({}));
    router.navigate.mockReset();
    alert.mockReset().mockResolvedValue({ isConfirmed: false } as never);
    await TestBed.configureTestingModule({
      imports: [ProductFormComponent],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
        { provide: CategoryService, useValue: { getCategories: vi.fn(() => of([])) } },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null }, queryParamMap: { get: () => null } } } }
      ]
    }).compileComponents();
  });

  it('protects a new variant from being lost when leaving a pristine product', async () => {
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.form.pristine).toBe(true);
    component.addVariant();
    expect(component.form.dirty).toBe(true);
    expect(await component.canDeactivate()).toBe(false);
    component.removeVariant(0);
    expect(component.form.dirty).toBe(true);
  });

  it('requires confirmation before deleting a saved variant and retains it on failure', async () => {
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.productId = 'product-qa';
    component.addVariant();
    component.variants.at(0).patchValue({ id: 'variant-qa', name: 'Talla S' });
    await component.removeVariant(0);
    expect(api.delete).not.toHaveBeenCalled();
    alert.mockResolvedValueOnce({ isConfirmed: true } as never);
    api.delete.mockReturnValueOnce(throwError(() => new Error('fallo')));
    await component.removeVariant(0);
    expect(component.variants.length).toBe(1);
    expect(component.removingVariant).toBe(false);
    alert.mockResolvedValueOnce({ isConfirmed: true } as never);
    await component.removeVariant(0);
    expect(api.delete).toHaveBeenCalledWith('/products/product-qa/variants/variant-qa');
    expect(component.variants.length).toBe(0);
  });

  it('retains successful variant IDs, shows the partial error, and retries only the failed create', () => {
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.form.patchValue({ name: 'Producto de prueba' });
    component.addVariant();
    component.addVariant();
    component.variants.at(0).patchValue({ name: 'Pequeño' });
    component.variants.at(1).patchValue({ name: 'Grande' });
    api.post.mockReturnValueOnce(of({ id: 'variant-1' })).mockReturnValueOnce(throwError(() => new Error('reproducible')));

    (component as never as { saveVariantsAfterCreate: (id: string, variants: unknown[]) => void })
      .saveVariantsAfterCreate('product-1', component.variants.getRawValue());

    fixture.detectChanges();
    expect(component.isEditMode).toBe(true);
    expect(component.productId).toBe('product-1');
    expect(component.activeTab).toBe('variants');
    expect(component.variantSaveError).toContain('1 variante(s) no se pudieron guardar');
    expect(component.variants.at(0).get('id')?.value).toBe('variant-1');
    expect(fixture.nativeElement.querySelector('[role="alert"]')?.textContent).toContain('Guardado parcial');
    expect(router.navigate).not.toHaveBeenCalled();

    api.put.mockReturnValue(of({}));
    api.post.mockReturnValue(of({ id: 'variant-2' }));
    (component as never as { saveVariants: (id: string, variants: unknown[]) => void })
      .saveVariants('product-1', component.variants.getRawValue());

    expect(api.put).toHaveBeenCalledWith('/products/product-1/variants/variant-1', expect.any(Object));
    expect(api.post).toHaveBeenCalledTimes(3);
    expect(component.variantSaveError).toBe('');
    expect(router.navigate).toHaveBeenCalledWith(['/products']);
  });

  it('asks before leaving dirty changes and lets the user stay', async () => {
    const component = TestBed.createComponent(ProductFormComponent).componentInstance;
    component.form.patchValue({ name: 'Sin guardar' });
    component.form.get('name')?.markAsDirty();
    alert.mockResolvedValueOnce({ isConfirmed: false } as never);
    expect(await component.canDeactivate()).toBe(false);
    expect(alert).toHaveBeenCalledWith(expect.objectContaining({ title: 'Hay cambios sin guardar' }));

    alert.mockResolvedValueOnce({ isConfirmed: true } as never);
    expect(await component.canDeactivate()).toBe(true);
  });

  it('keeps every product section reachable through labeled tabs', () => {
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    const tabs = [...fixture.nativeElement.querySelectorAll('button[role="tab"]')].map((button: Element) => button.textContent?.trim());
    expect(tabs.some((tab) => tab?.includes('General'))).toBe(true);
    expect(tabs.some((tab) => tab?.includes('Inventario y precios'))).toBe(true);
    expect(tabs.some((tab) => tab?.includes('Variantes'))).toBe(true);

    const generalTab = fixture.nativeElement.querySelector('#product-tab-general') as HTMLButtonElement;
    generalTab.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTab).toBe('inventory');
    expect(fixture.nativeElement.querySelector('#product-tab-inventory').getAttribute('aria-selected')).toBe('true');
    expect(fixture.nativeElement.querySelector('#product-tab-inventory').tabIndex).toBe(0);

    fixture.nativeElement.querySelector('#product-tab-inventory')
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'End', bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTab).toBe('variants');
    expect(fixture.nativeElement.querySelector('#product-panel-variants')).not.toBeNull();
  });

  it('shows supplier offers in edit mode and submits a company-scoped product association', () => {
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    fixture.componentInstance.productId = 'product-a';
    fixture.componentInstance.isEditMode = true;
    fixture.componentInstance.suppliers = [{ id: 'supplier-a', name: 'Distribuidora Norte' }];
    fixture.componentInstance.offerSupplierId = 'supplier-a';
    fixture.componentInstance.offerSku = 'N-160';
    fixture.componentInstance.offerUnitCost = 12.5;

    expect(fixture.componentInstance.isEditMode).toBe(true);
    fixture.componentInstance.addSupplierOffer();
    expect(api.post).toHaveBeenCalledWith('/supplier-product-links/', expect.objectContaining({
      product_id: 'product-a', supplier_id: 'supplier-a', variant_id: null,
      supplier_sku: 'N-160', unit_cost: 12.5, currency: 'COP', is_preferred: false
    }));
  });

  it('requires an explicit currency for costs and preserves a selected foreign currency', () => {
    const component = TestBed.createComponent(ProductFormComponent).componentInstance;
    component.productId = 'product-a'; component.offerSupplierId = 'supplier-a';
    component.offerUnitCost = 45000; component.offerCurrency = '';
    component.addSupplierOffer();
    expect(api.post).not.toHaveBeenCalled();
    expect(component.offersError).toContain('moneda');
    for (const currency of ['MXN', 'USD']) {
      component.offerUnitCost = 45000; component.offerCurrency = currency;
      component.addSupplierOffer();
      expect(api.post).toHaveBeenLastCalledWith('/supplier-product-links/', expect.objectContaining({ currency, unit_cost: 45000 }));
    }
  });

  it('edits an offer with its version and cancels without saving', () => {
    const component = TestBed.createComponent(ProductFormComponent).componentInstance;
    component.productId = 'p1';
    const offer = { id: 'o1', product_id: 'p1', supplier_id: 's1', variant_id: 'v1', supplier_sku: 'N',
      unit_cost: 10, currency: 'COP', minimum_order_quantity: 2, lead_time_days: 3, is_preferred: false, updated_at: '2026-01-01T00:00:00' };
    component.editSupplierOffer(offer);
    component.cancelOfferEdit();
    expect(api.patch).not.toHaveBeenCalled();
    component.editSupplierOffer(offer);
    component.offerPreferred = true; component.offerUnitCost = 15;
    component.addSupplierOffer();
    expect(api.patch).toHaveBeenCalledWith('/supplier-product-links/o1', expect.objectContaining({
      unit_cost: 15, currency: 'COP', is_preferred: true, minimum_order_quantity: 2,
      lead_time_days: 3, expected_updated_at: '2026-01-01T00:00:00'
    }));
  });

  it('prefills the supplier when opening product creation from a supplier profile', () => {
    TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: {
      paramMap: { get: () => null },
      queryParamMap: { get: (key: string) => ({ supplier_id: 'supplier-a', supplier_name: 'Distribuidora Norte' }[key] || null) }
    } } });
    api.get.mockReset().mockImplementation(() => of([{ id: 'supplier-a', name: 'Distribuidora Norte' }]));
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.form.get('supplier_id')?.value).toBe('supplier-a');
    expect(fixture.componentInstance.contextSupplierName).toBe('Distribuidora Norte');
    expect(fixture.nativeElement.textContent).toContain('Este producto se creará con');
  });

  it('opens the supplier offer tab with the selected supplier when editing from its profile', () => {
    TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: {
      paramMap: { get: (key: string) => key === 'id' ? 'product-a' : null },
      queryParamMap: { get: (key: string) => ({ supplier_id: 'supplier-a', supplier_name: 'Distribuidora Norte' }[key] || null) }
    } } });
    api.get.mockReset().mockImplementation((path?: string) => of(path?.startsWith('/products/')
      ? { id: 'product-a', name: 'Producto', variants: [], images: [] }
      : [{ id: 'supplier-a', name: 'Distribuidora Norte' }]));
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    expect(fixture.componentInstance.activeTab).toBe('suppliers');
    expect(fixture.componentInstance.offerSupplierId).toBe('supplier-a');
  });

  it('creates and selects a supplier without discarding the current product form', () => {
    api.post.mockReturnValue(of({ id: 'supplier-new', name: 'Proveedor nuevo' }));
    const fixture = TestBed.createComponent(ProductFormComponent);
    fixture.detectChanges();
    fixture.componentInstance.form.patchValue({ name: 'Producto en edición' });
    fixture.componentInstance.showQuickSupplierForm = true;
    fixture.componentInstance.quickSupplierName = '  Proveedor nuevo  ';
    fixture.componentInstance.createSupplierQuickly();
    expect(api.post).toHaveBeenCalledWith('/suppliers', { name: 'Proveedor nuevo', email: undefined, phone: undefined });
    expect(fixture.componentInstance.form.get('name')?.value).toBe('Producto en edición');
    expect(fixture.componentInstance.offerSupplierId).toBe('supplier-new');
    expect(fixture.componentInstance.showQuickSupplierForm).toBe(false);
  });

  it('offers only active saved variants when associating a supplier offer', () => {
    const fixture = TestBed.createComponent(ProductFormComponent);
    const component = fixture.componentInstance;
    component.isEditMode = true;
    component.addVariant();
    component.variants.at(0).patchValue({ id: 'active-variant', name: 'Rojo', is_active: true });
    component.addVariant();
    component.variants.at(1).patchValue({ id: 'inactive-variant', name: 'Archivada', is_active: false });
    component.setTab('suppliers');
    fixture.detectChanges();

    const options = Array.from(fixture.nativeElement.querySelectorAll('#offer-variant option')) as HTMLOptionElement[];
    expect(options.map(option => option.value)).toContain('active-variant');
    expect(options.map(option => option.value)).not.toContain('inactive-variant');
  });
});
