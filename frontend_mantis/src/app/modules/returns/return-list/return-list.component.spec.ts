import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ReturnListComponent } from './return-list.component';
import { ReturnOrder, ReturnService } from '../../../core/services/return.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';

describe('ReturnListComponent loading states', () => {
  it('shows an explicit error with retry instead of presenting a failed request as an empty list', async () => {
    const service = { getReturns: vi.fn().mockReturnValue(throwError(() => new Error('offline'))) };
    await TestBed.configureTestingModule({
      imports: [ReturnListComponent],
      providers: [provideRouter([]), { provide: ReturnService, useValue: service },
        { provide: PermissionService, useValue: { hasPermission: () => false } }]
    }).compileComponents();

    const fixture = TestBed.createComponent(ReturnListComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No pudimos cargar las devoluciones');
    expect(fixture.nativeElement.textContent).toContain('Reintentar');
    expect(fixture.nativeElement.textContent).not.toContain('Aún no hay devoluciones registradas');
  });

  it('shows the empty state only after a successful empty response', async () => {
    const service = { getReturns: vi.fn().mockReturnValue(of([])) };
    await TestBed.configureTestingModule({
      imports: [ReturnListComponent],
      providers: [provideRouter([]), { provide: ReturnService, useValue: service },
        { provide: PermissionService, useValue: { hasPermission: () => false } }]
    }).compileComponents();

    const fixture = TestBed.createComponent(ReturnListComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Aún no hay devoluciones registradas');
    expect(fixture.nativeElement.textContent).not.toContain('No pudimos cargar las devoluciones');
  });

  it('lets view_sales inspect pending returns without exposing management actions', async () => {
    const pendingReturn = {
      id: 'return-1234', sale_id: 'sale-1234', return_type: 'PARTIAL', status: 'PENDING', reason: 'Producto defectuoso',
      total_refund: 12000, refund_status: 'NOT_REQUIRED', refund_reference: null,
      created_at: '2026-12-17T12:00:00Z', creator: { full_name: 'Vendedor' }
    } as unknown as ReturnOrder;
    const service = {
      getReturns: vi.fn().mockReturnValue(of([pendingReturn])),
      approveReturn: vi.fn(),
      rejectReturn: vi.fn()
    };
    await TestBed.configureTestingModule({
      imports: [ReturnListComponent],
      providers: [
        provideRouter([]),
        { provide: ReturnService, useValue: service },
        { provide: PermissionService, useValue: { hasPermission: (permission: string) => permission === 'view_sales' } },
        { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' }, currentUserValue: null } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(ReturnListComponent);
    fixture.detectChanges();
    const router = TestBed.inject(Router);
    const navigate = vi.spyOn(router, 'navigate');
    const text = fixture.nativeElement.textContent as string;
    expect(text).toContain('Producto defectuoso');
    expect(text).toContain('Pendiente');
    expect(text).not.toContain('Nueva Devolución');
    expect(fixture.nativeElement.querySelector('button[title="Aprobar"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('button[title="Rechazar"]')).toBeNull();

    fixture.componentInstance.createReturn();
    fixture.componentInstance.approveReturn(pendingReturn);
    fixture.componentInstance.rejectReturn(pendingReturn);
    expect(navigate).not.toHaveBeenCalled();
    expect(service.approveReturn).not.toHaveBeenCalled();
    expect(service.rejectReturn).not.toHaveBeenCalled();
  });
});
