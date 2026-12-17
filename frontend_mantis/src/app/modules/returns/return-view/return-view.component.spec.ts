import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AuthService } from '../../../core/services/auth.service';
import { PermissionService } from '../../../core/services/permission.service';
import { ReturnService, ReturnOrder } from '../../../core/services/return.service';
import { ReturnViewComponent } from './return-view.component';

describe('Return detail permissions and recovery', () => {
  const create = (getReturn: ReturnType<typeof vi.fn>, canManage: boolean) => {
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: {} },
      { provide: ReturnService, useValue: { getReturn } },
      { provide: AuthService, useValue: {} },
      { provide: PermissionService, useValue: { hasPermission: (permission: string) => permission === 'manage_sales' && canManage } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] });
    return TestBed.runInInjectionContext(() => new ReturnViewComponent());
  };

  it('retries a temporary failure', () => {
    const result = { id: 'a' };
    const request = vi.fn().mockReturnValueOnce(throwError(() => ({ status: 503 }))).mockReturnValueOnce(of(result));
    const component = create(request, false);
    component.loadReturn('a');
    expect(component.errorMessage).toBeTruthy();
    expect(component.canRetryLoad).toBe(true);
    component.retryLoad();
    expect(component.returnOrder).toBe(result);
    expect(component.errorMessage).toBe('');
  });

  it.each([403, 404])('does not offer retry for %s', status => {
    const component = create(vi.fn().mockReturnValue(throwError(() => ({ status }))), false);
    component.loadReturn('a');
    expect(component.canRetryLoad).toBe(false);
  });

  it('prevents read-only users from initiating mutations', () => {
    const component = create(vi.fn(), false);
    const order = {} as ReturnOrder;
    expect(component.canManageSales).toBe(false);
    expect(component.approveReturn(order)).toBeUndefined();
    expect(component.rejectReturn(order)).toBeUndefined();
    expect(component.registerRefund(order)).toBeUndefined();
  });

  it('shows return statuses in Spanish', () => {
    const component = create(vi.fn(), false);
    expect(component.getStatusLabel('PENDING')).toBe('Pendiente');
    expect(component.getStatusLabel('APPROVED')).toBe('Aprobada');
    expect(component.getStatusLabel('REJECTED')).toBe('Rechazada');
  });

  it('ignores a response from a previously selected return', () => {
    const first = new Subject<ReturnOrder>();
    const second = { id: 'b' } as ReturnOrder;
    const request = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(of(second));
    const component = create(request, true);
    component.loadReturn('a');
    component.loadReturn('b');
    first.next({ id: 'a' } as ReturnOrder);
    expect(component.returnOrder).toBe(second);
  });
});
