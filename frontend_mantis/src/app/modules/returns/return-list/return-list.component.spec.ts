import { TestBed } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { Router, provideRouter } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ReturnListComponent } from './return-list.component';
import { ReturnOrder, ReturnService } from '../../../core/services/return.service';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';

describe('ReturnListComponent loading states', () => {
  it('keeps the latest status results and searches accents and references', () => {
    const old = new Subject<ReturnOrder[]>(), current = new Subject<ReturnOrder[]>();
    const service = { getReturns: vi.fn().mockReturnValueOnce(old).mockReturnValueOnce(current) };
    TestBed.configureTestingModule({ providers: [
      provideRouter([]), { provide: ReturnService, useValue: service },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: AuthService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: ReturnListComponent, useFactory: () => new ReturnListComponent() }
    ] });
    const component = TestBed.inject(ReturnListComponent);
    component.loadReturns();
    component.filterStatus = 'PENDING';
    component.list.query = 'agil';
    component.loadReturns();
    current.next([{ id: 'return-2', sale_id: 'sale-2', reason: 'Motivo Ágil' } as ReturnOrder]);
    old.next([{ id: 'return-1' } as ReturnOrder]);
    expect(service.getReturns).toHaveBeenLastCalledWith(undefined, 'PENDING', true, { search: 'agil', skip: 0, limit: 51 });
    expect(component.list.rows.map(row => row.id)).toEqual(['return-2']);
  });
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
