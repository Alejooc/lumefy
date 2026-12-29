import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';



import { AuthService } from '../../../core/services/auth.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { ClientService } from '../client.service';
import { ClientViewComponent } from './client-view.component';

describe('ClientViewComponent statement safety', () => {
  it('traps Tab in the payment dialog and closes it with Escape', async () => {
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'client-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ClientService, useValue: {} },
      { provide: AuthService, useValue: { currentCompany: of(null), currentUserValue: { role: { permissions: { manage_clients: true } } } } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new ClientViewComponent());
    const dialog = document.createElement('div');
    const first = document.createElement('button');
    const last = document.createElement('button');
    dialog.append(first, last);
    document.body.append(dialog);
    const keydown = (key: string, shiftKey = false) => ({
      currentTarget: dialog, key, shiftKey, preventDefault: vi.fn()
    } as unknown as KeyboardEvent);
    try {
      first.focus();
      component.onPaymentModalKeydown(keydown('Tab', true));
      expect(document.activeElement).toBe(last);
      last.focus();
      component.onPaymentModalKeydown(keydown('Tab'));
      expect(document.activeElement).toBe(first);
      component.showPaymentModal = true;
      component.onPaymentModalKeydown(keydown('Escape'));
      expect(component.showPaymentModal).toBe(false);
    } finally {
      dialog.remove();
    }
  });

  it('blocks account payment when the statement fails and allows it after a successful retry', async () => {
    const statement = { current_balance: 42, entries: [] };
    const service = { getStatement: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of(statement)) };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'client-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ClientService, useValue: service },
      { provide: AuthService, useValue: { currentCompany: of(null), currentUserValue: { role: { permissions: { manage_clients: true } } } } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ClientViewComponent());
    component.clientId = 'client-1';
    component.loadStatement();
    component.openPaymentModal();
    expect(component.statementLoadError).toBeTruthy();
    expect(component.showPaymentModal).toBe(false);

    component.loadStatement();
    component.openPaymentModal();
    expect(component.statement).toEqual(statement);
    expect(component.paymentForm.get('amount')?.value).toBe(42);
    expect(component.showPaymentModal).toBe(true);
  });
});

describe('Client payment recovery', () => {
  it('keeps a rejected payment editable and sends corrected data with a new key', async () => {
    const service = { registerPayment: vi.fn().mockReturnValue(throwError(() => ({ status: 400, error: { detail: 'Saldo rechazado' } }))) };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'client-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ClientService, useValue: service },
      { provide: AuthService, useValue: { currentUserValue: { id: 'user', company_id: 'company', role: { permissions: { manage_clients: true } } } } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new ClientViewComponent());
    component.clientId = 'client-rejection-test';
    component.showPaymentModal = true;
    component.paymentForm.setValue({ amount: 42, description: 'Abono', reference_id: 'R1' });
    component.submitPayment();
    expect(component.showPaymentModal).toBe(true);
    expect(component.paymentError).toBe('Saldo rechazado');
    expect(component.hasPendingPayment).toBe(false);
    component.paymentForm.patchValue({ amount: 20 });
    component.submitPayment();
    expect(service.registerPayment.mock.calls[1][1].amount).toBe(20);
    expect(service.registerPayment.mock.calls[1][2]).not.toBe(service.registerPayment.mock.calls[0][2]);
  });

  it('blocks account changes for a view-only client role', async () => {
    const service = { registerPayment: vi.fn(), createActivity: vi.fn() };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'client-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ClientService, useValue: service },
      { provide: AuthService, useValue: { currentUserValue: { id: 'reader', company_id: 'company', role: { permissions: { view_clients: true } } } } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new ClientViewComponent());
    component.clientId = 'client-1';
    component.statement = { current_balance: 42, entries: [] } as never;
    component.activityForm.setValue({ type: 'NOTE', content: 'No debe escribir' });
    component.openPaymentModal();
    component.submitPayment();
    component.submitActivity();
    expect(component.canManageClients).toBe(false);
    expect(component.showPaymentModal).toBe(false);
    expect(service.registerPayment).not.toHaveBeenCalled();
    expect(service.createActivity).not.toHaveBeenCalled();
  });

  it('retries the exact payment after a lost response and reload', async () => {
    const service = {
      registerPayment: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of({}))
    };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'client-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ClientService, useValue: service },
      { provide: AuthService, useValue: { currentUserValue: { id: 'user', company_id: 'company', role: { permissions: { manage_clients: true } } } } },
      { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const storage = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key)
    });
    try {
      const first = TestBed.runInInjectionContext(() => new ClientViewComponent());
      first.clientId = 'client-1';
      first.paymentForm.setValue({ amount: 42, description: 'Abono', reference_id: 'R1' });
      first.submitPayment();
      const original = service.registerPayment.mock.calls[0];
      const restored = TestBed.runInInjectionContext(() => new ClientViewComponent());
      restored.clientId = 'client-1';
      vi.spyOn(restored, 'loadAll').mockImplementation(() => undefined);
      vi.spyOn(restored, 'chooseRecovery').mockResolvedValue('retry');
      expect(restored.hasPendingPayment).toBe(true);
      await restored.recoverPayment();
      expect(service.registerPayment.mock.calls[1]).toEqual(original);
      expect(restored.hasPendingPayment).toBe(false);
    } finally { vi.unstubAllGlobals(); }
  });
});
