import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { SaleService, Sale } from '../../../core/services/sale.service';
import { ReturnOrderCreate, ReturnService } from '../../../core/services/return.service';
import { AuthService } from '../../../core/services/auth.service';
import { StoredRequestAttempts } from '../../../core/services/stored-request-attempts';
import Swal from 'sweetalert2';
import { ReturnFormComponent } from './return-form.component';

const sale = {
  id: 'sale-12345678',
  branch_id: 'branch-1',
  user_id: 'user-1',
  status: 'COMPLETED',
  subtotal: 180,
  tax: 0,
  discount: 20,
  shipping_cost: 0,
  total: 180,
  created_at: new Date().toISOString(),
  items: [{ id: 'line-1', product_id: 'product-1', quantity: 2, price: 100, discount: 20, total: 180,
    product: { name: 'Producto', sku: 'SKU-1' } }]
} as Sale;

async function createForm(getReturns: ReturnService['getReturns']) {
  const saleApi = { getSale: vi.fn().mockReturnValue(of(sale)) };
  const returnApi = { getReturns: vi.fn(getReturns), createReturn: vi.fn() };
  await TestBed.configureTestingModule({
    imports: [ReturnFormComponent],
    providers: [
      provideRouter([]),
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: convertToParamMap({}) } } },
      { provide: SaleService, useValue: saleApi },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: ReturnService, useValue: returnApi }
    ]
  }).compileComponents();
  const fixture = TestBed.createComponent(ReturnFormComponent);
  fixture.detectChanges();
  fixture.componentInstance.saleId = sale.id;
  fixture.componentInstance.searchSale();
  fixture.detectChanges();
  return { fixture, component: fixture.componentInstance, returnApi };
}

describe('ReturnFormComponent returnable item loading', () => {
  it('presenta estados de venta en español con fallback para valores nuevos', async () => {
    const { component } = await createForm(vi.fn().mockReturnValue(of([])));
    expect(component.saleStatusLabel('COMPLETED')).toBe('Completada');
    expect(component.saleStatusLabel('DELIVERED')).toBe('Entregada');
    expect(component.saleStatusLabel('UNKNOWN')).toBe('UNKNOWN');
  });

  it('associates the sale ID label with its search field', async () => {
    const { fixture, component } = await createForm(vi.fn().mockReturnValue(of([])));
    component.sale = null;
    fixture.detectChanges();
    const label = fixture.nativeElement.querySelector('label[for="return-sale-id"]');
    const input = fixture.nativeElement.querySelector('#return-sale-id');

    expect(label.textContent).toContain('ID de Venta');
    expect(input).not.toBeNull();
  });

  it('shows selectable, labelled return cards below desktop width', async () => {
    const { fixture, component } = await createForm(vi.fn().mockReturnValue(of([])));
    const cards = fixture.nativeElement.querySelectorAll('.return-item-cards .return-item-card');

    expect(cards.length).toBe(1);
    expect(cards[0].textContent).toContain('Cantidad a devolver');
    expect(cards[0].textContent).toContain('Reembolso unitario');
    expect(cards[0].textContent).toContain('Subtotal de reembolso');
    expect(fixture.nativeElement.querySelector('.return-item-cards').classList.contains('d-lg-none')).toBe(true);
    expect(fixture.nativeElement.querySelector('.table-responsive').classList.contains('d-lg-block')).toBe(true);

    cards[0].querySelector('input[type="checkbox"]').click();
    fixture.detectChanges();
    expect(component.formItems[0].selected).toBe(true);
    expect(component.totalRefund).toBe(180);
  });

  it('retries the original return after an uncertain response', async () => {
    const { component, returnApi } = await createForm(vi.fn().mockReturnValue(of([])));
    const attempts = new StoredRequestAttempts<ReturnOrderCreate>('sales', 'return');
    const attempt = attempts.start(sale.id, { sale_id: sale.id, items: [{ sale_item_id: 'line-1', quantity: 1 }] });
    returnApi.createReturn.mockReturnValueOnce(throwError(() => ({ status: 0 }))).mockReturnValueOnce(of({ id: 'return' }));
    const alert = vi.spyOn(Swal, 'fire').mockResolvedValue({} as never);
    const navigation = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    try {
      component.retryReturn(sale.id);
      expect(component.pendingReturn).toBe(true);
      component.retryReturn(sale.id);
      expect(returnApi.createReturn).toHaveBeenNthCalledWith(1, attempt.payload, attempt.key);
      expect(returnApi.createReturn).toHaveBeenNthCalledWith(2, attempt.payload, attempt.key);
      expect(component.pendingReturn).toBe(false);
    } finally {
      attempts.confirmed(sale.id);
      alert.mockRestore();
      navigation.mockRestore();
    }
  });
  it('keeps return submission unavailable after a failed outstanding-return lookup and retries in place', async () => {
    const getReturns = vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of([]));
    const { fixture, component, returnApi } = await createForm(getReturns);

    expect(fixture.nativeElement.textContent).toContain('No se pudo confirmar cuánto producto sigue disponible');
    expect(fixture.nativeElement.textContent).not.toContain('Esta venta no tiene productos disponibles');
    expect(component.returnItemsLoaded).toBe(false);
    expect(component.submitReturn()).toBeUndefined();

    fixture.nativeElement.querySelector('.alert-danger button').click();
    fixture.detectChanges();

    expect(returnApi.getReturns).toHaveBeenCalledTimes(2);
    expect(component.returnItemsLoaded).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Producto');
  });

  it('calculates refunds from the sold line total, including the original discount', async () => {
    const { component } = await createForm(vi.fn().mockReturnValue(of([])));
    const item = component.formItems[0];
    item.selected = true;
    item.quantity = 1;

    expect(component.unitRefund(item.saleItem)).toBe(90);
    expect(component.totalRefund).toBe(90);
  });
});
