import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import Swal from 'sweetalert2';
import { ApiService } from '../../../core/services/api.service';
import { CategoryService } from '../../categories/category.service';
import { ProductFormComponent } from './product-form.component';

describe('ProductFormComponent recovery', () => {
  const api = {
    get: vi.fn(() => of([])),
    post: vi.fn(() => of({})),
    put: vi.fn(() => of({})),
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
        { provide: CategoryService, useValue: { getCategories: vi.fn(() => of([])) } },
        { provide: Router, useValue: router },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => null }, queryParamMap: { get: () => null } } } }
      ]
    }).compileComponents();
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
});
