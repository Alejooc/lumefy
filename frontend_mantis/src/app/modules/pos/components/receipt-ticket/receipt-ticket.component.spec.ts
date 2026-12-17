import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { ReceiptTicketComponent } from './receipt-ticket.component';

describe('ReceiptTicketComponent mixed tender', () => {
  it('prints tender allocations separately from cash received and change', async () => {
    await TestBed.configureTestingModule({ imports: [ReceiptTicketComponent] }).compileComponents();
    const fixture = TestBed.createComponent(ReceiptTicketComponent);
    fixture.componentRef.setInput('sale', {
      id: 'sale-1', total: 100, change: 10, items: [], payment_method: 'MIXED', amount_paid: 100,
      payment_splits: [{ method: 'CASH', amount: 30 }, { method: 'CARD', amount: 70 }], cash_received: 40, date: new Date()
    });
    fixture.detectChanges();

    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Mixto');
    expect(text).toContain('Efectivo:');
    expect(text).toContain('Tarjeta:');
    expect(text).toContain('Efectivo recibido:');
    expect(text).not.toContain('Pagó con:');
  });
});
