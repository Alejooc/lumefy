import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { BranchService } from '../../../core/services/branch.service';
import { ProductService } from '../../../core/services/product.service';
import { PermissionService } from '../../../core/services/permission.service';
import { SupplierService } from '../../../core/services/supplier.service';
import { ProcurementService } from '../../../core/services/procurement.service';
import { PurchaseRequestsComponent } from './purchase-requests.component';

describe('PurchaseRequestsComponent permissions', () => {
  it('hides and blocks procurement actions without inventory management', async () => {
    const procurement = {
      listRequests: vi.fn().mockReturnValue(of([])),
      createRequest: vi.fn(),
      updateRequestStatus: vi.fn(),
      createQuote: vi.fn(),
      acceptQuote: vi.fn()
    };
    await TestBed.configureTestingModule({
      imports: [PurchaseRequestsComponent],
      providers: [
        { provide: ProcurementService, useValue: procurement },
        { provide: BranchService, useValue: { getBranches: vi.fn().mockReturnValue(of([])) } },
        { provide: ProductService, useValue: { getProducts: vi.fn().mockReturnValue(of([])) } },
        { provide: SupplierService, useValue: { getSuppliers: vi.fn().mockReturnValue(of([])) } },
        { provide: PermissionService, useValue: { hasPermission: vi.fn().mockReturnValue(false) } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(PurchaseRequestsComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.form.branch_id = 'branch-1';
    component.form.items[0] = { product_id: 'product-1', quantity: 1 };
    component.saveRequest();
    component.changeStatus({ id: 'request-1' } as never, 'SUBMITTED');
    component.beginQuote({ id: 'request-1', items: [] } as never);
    component.saveQuote({ id: 'request-1', items: [] } as never);
    component.acceptQuote('quote-1');
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).not.toContain('Nueva solicitud');
    expect(fixture.nativeElement.textContent).not.toContain('Aprobar');
    expect(fixture.nativeElement.textContent).not.toContain('Cotizar');
    expect(procurement.createRequest).not.toHaveBeenCalled();
    expect(procurement.updateRequestStatus).not.toHaveBeenCalled();
    expect(procurement.createQuote).not.toHaveBeenCalled();
    expect(procurement.acceptQuote).not.toHaveBeenCalled();
  });
});
