import { TestBed } from '@angular/core/testing';
import { of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { PermissionService } from '../../../core/services/permission.service';
import { ApiService } from '../../../core/services/api.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { InventoryWarehousesComponent } from './inventory-warehouses.component';

describe('InventoryWarehousesComponent permissions', () => {
  it('ignores locations returned for a previously selected warehouse', () => {
    const first = new Subject<unknown[]>(), second = new Subject<unknown[]>();
    const get = vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second);
    TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: { get } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new InventoryWarehousesComponent());
    component.selectWarehouse('first');
    component.selectWarehouse('second');
    first.next([{ id: 'old', name: 'Anterior' }]);
    expect(component.loading).toBe(true);
    expect(component.locations).toEqual([]);
    second.next([{ id: 'new', name: 'Actual' }]);
    expect(component.locationList.rows.map(row => row.id)).toEqual(['new']);
    expect(component.loading).toBe(false);
  });

  it('retains the warehouse draft after a failed save', () => {
    const post = vi.fn().mockReturnValue(throwError(() => ({ error: { detail: 'Código duplicado' } })));
    TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: { post } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: {} }
    ] });
    const component = TestBed.runInInjectionContext(() => new InventoryWarehousesComponent());
    component.warehouseForm = { branch_id: 'branch', name: 'Bodega', code: 'B1', is_default: false, allows_ecommerce: true };
    component.saveWarehouse();
    expect(component.modalError).toBe('Código duplicado');
    expect(component.warehouseForm.name).toBe('Bodega');
    expect(component.saving).toBe(false);
  });
  it('announces the dialogs and traps, closes, and restores keyboard focus', async () => {
    await TestBed.configureTestingModule({
      imports: [InventoryWarehousesComponent],
      providers: [
        { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([])), post: vi.fn() } },
        { provide: PermissionService, useValue: { hasPermission: vi.fn().mockReturnValue(true) } },
        { provide: SweetAlertService, useValue: { success: vi.fn(), error: vi.fn() } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(InventoryWarehousesComponent);
    fixture.detectChanges();
    const trigger = fixture.nativeElement.querySelector('#warehouse-trigger') as HTMLButtonElement;
    trigger.focus();
    trigger.click();
    fixture.detectChanges();

    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    const branch = fixture.nativeElement.querySelector('#warehouse-branch') as HTMLSelectElement;
    await vi.waitFor(() => expect(document.activeElement).toBe(branch));
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBe('warehouse-modal-title');
    expect(branch.labels[0].htmlFor).toBe('warehouse-branch');
    expect(document.activeElement).toBe(branch);

    const closeButton = dialog.querySelector('.btn-close') as HTMLButtonElement;
    closeButton.focus();
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true }));
    const saveButton = fixture.nativeElement.querySelector('.modal-footer button:last-child') as HTMLButtonElement;
    expect(document.activeElement).toBe(saveButton);
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    expect(document.activeElement).toBe(closeButton);

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    await vi.waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });


  it('hides creation controls and blocks warehouse/location writes for read-only users', async () => {
    const post = vi.fn();
    await TestBed.configureTestingModule({
      imports: [InventoryWarehousesComponent],
      providers: [
        { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([])), post } },
        { provide: PermissionService, useValue: { hasPermission: vi.fn().mockReturnValue(false) } },
        { provide: SweetAlertService, useValue: { success: vi.fn(), error: vi.fn() } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(InventoryWarehousesComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;

    expect(fixture.nativeElement.textContent).toContain('Solo consulta');
    expect(fixture.nativeElement.textContent).not.toContain('Nueva bodega');
    expect(fixture.nativeElement.textContent).not.toContain('Nueva ubicación');

    component.openWarehouseModal();
    component.openLocationModal();
    component.warehouseForm = { branch_id: 'branch-1', name: 'Bodega', code: 'BOD', is_default: false, allows_ecommerce: true };
    component.locationForm = { name: 'Picking', code: 'PICK', location_type: 'PICKING', is_dispatch_location: false };
    component.saveWarehouse();
    component.saveLocation();

    expect(component.showWarehouseModal).toBe(false);
    expect(component.showLocationModal).toBe(false);
    expect(post).not.toHaveBeenCalled();
  });
});
