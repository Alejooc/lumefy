import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { SaleService } from './sale.service';
import { environment } from '../../../environments/environment';

describe('SaleService pagination', () => {
  let service: SaleService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()]
    });
    service = TestBed.inject(SaleService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('sends offset and lookahead limit together with all active order filters', () => {
    service.getSales('CONFIRMED', undefined, {
      storefrontId: 'store-1',
      onlineOnly: true,
      paymentStatus: 'pending',
      paymentProvider: 'wompi'
    }, 50, 51).subscribe();

    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/sales`);
    expect(request.request.params.get('skip')).toBe('50');
    expect(request.request.params.get('limit')).toBe('51');
    expect(request.request.params.get('status')).toBe('CONFIRMED');
    expect(request.request.params.get('storefront_id')).toBe('store-1');
    expect(request.request.params.get('online_only')).toBe('true');
    expect(request.request.params.get('payment_status')).toBe('pending');
    expect(request.request.params.get('payment_provider')).toBe('wompi');
    request.flush([]);
  });

  it('keeps existing consumers on the first 100-row page by default', () => {
    service.getSales().subscribe();

    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/sales`);
    expect(request.request.params.get('skip')).toBe('0');
    expect(request.request.params.get('limit')).toBe('100');
    request.flush([]);
  });

  it('allows inline order-list errors to suppress the global dialog', () => {
    service.getSales(undefined, undefined, undefined, 0, 101, true).subscribe({ error: () => undefined });

    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/sales`);
    expect(request.request.headers.get('X-Suppress-Error')).toBe('true');
    request.flush([], { status: 503, statusText: 'Service Unavailable' });
  });

  it('keeps recoverable price-preview failures inline instead of opening the global dialog', () => {
    service.previewPrices('client-1', [{ product_id: 'product-1', quantity: 1, price: 25 }])
      .subscribe({ error: () => undefined });

    const request = http.expectOne((req) => req.url === `${environment.apiUrl}/sales/price-preview`);
    expect(request.request.headers.get('X-Suppress-Error')).toBe('true');
    request.flush({ detail: 'Preview temporalmente no disponible' }, { status: 503, statusText: 'Service Unavailable' });
  });
});
