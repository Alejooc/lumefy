import { TestBed } from '@angular/core/testing';
import { ChangeDetectorRef } from '@angular/core';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ExportService } from '../../../core/services/export.service';
import { PurchaseService } from '../../../core/services/purchase.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PurchaseListComponent } from './purchase-list.component';
import Swal from 'sweetalert2';

describe('PurchaseListComponent loading states', () => {
  it('separates a failed load from a genuinely empty purchase list and retries', async () => {
    const service = { getPurchases: vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({
      imports: [PurchaseListComponent],
      providers: [
        provideRouter([]),
        { provide: PurchaseService, useValue: service },
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ExportService, useValue: {} }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(PurchaseListComponent);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('No pudimos cargar las órdenes de compra');
    expect(fixture.nativeElement.textContent).toContain('Reintentar');
    expect(fixture.nativeElement.textContent).not.toContain('Aún no hay órdenes de compra');

    fixture.nativeElement.querySelector('button.btn-outline-danger').click();
    fixture.detectChanges();
    expect(service.getPurchases).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('Aún no hay órdenes de compra');
    expect(fixture.nativeElement.textContent).not.toContain('No pudimos cargar las órdenes de compra');
  });

  it('does not offer deletion to a read-only inventory role', async () => {
    const service = { getPurchases: vi.fn().mockReturnValue(of([])), deletePurchase: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [PurchaseListComponent],
      providers: [provideRouter([]), { provide: PurchaseService, useValue: service },
        { provide: PermissionService, useValue: { hasPermission: () => false } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }, { provide: ExportService, useValue: {} }]
    }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new PurchaseListComponent());
    await component.deleteDraft({ id: 'draft-12345678', status: 'DRAFT' } as never);
    expect(service.deletePurchase).not.toHaveBeenCalled();
  });

  it('asks before deleting a draft, calls the API and refreshes the list', async () => {
    const service = { getPurchases: vi.fn().mockReturnValue(of([])), deletePurchase: vi.fn().mockReturnValue(of({ ok: true })) };
    await TestBed.configureTestingModule({
      imports: [PurchaseListComponent],
      providers: [
        provideRouter([]),
        { provide: PurchaseService, useValue: service },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
        { provide: ExportService, useValue: {} }
      ]
    }).compileComponents();
    const confirm = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true } as never);
    const component = TestBed.runInInjectionContext(() => new PurchaseListComponent());
    try {
      component.deleteDraft({ id: 'draft-12345678', status: 'DRAFT' } as never);
      await vi.waitFor(() => expect(service.deletePurchase).toHaveBeenCalledWith('draft-12345678'));
      expect(service.getPurchases).toHaveBeenCalledTimes(1); // actualización tras borrar
    } finally {
      confirm.mockRestore();
    }
  });
});
