import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { PermissionService } from '../../../core/services/permission.service';
import { InventoryService } from '../inventory.service';
import { StockTakeListComponent } from './stock-take-list.component';

describe('StockTakeListComponent loading states', () => {
  const permissions = { hasPermission: vi.fn<(permission: string) => boolean>() };

  it('distinguishes a failed load from a successful empty result and allows retry', async () => {
    permissions.hasPermission.mockReturnValue(false);
    const getStockTakes = vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([]));
    const inventory = { getStockTakes, createStockTake: vi.fn() };
    const api = { get: vi.fn().mockReturnValue(of([{ id: 'branch-1', name: 'Centro' }])) };
    await TestBed.configureTestingModule({
      imports: [StockTakeListComponent],
      providers: [provideRouter([]), { provide: InventoryService, useValue: inventory }, { provide: ApiService, useValue: api }, { provide: PermissionService, useValue: permissions }]
    }).compileComponents();

    const fixture = TestBed.createComponent(StockTakeListComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No pudimos cargar las tomas de inventario');
    expect(fixture.nativeElement.textContent).toContain('Reintentar');
    expect(fixture.nativeElement.textContent).not.toContain('No hay tomas de inventario.');

    const retry = [...fixture.nativeElement.querySelectorAll('button')].find((button) => button.textContent.includes('Reintentar'));
    retry.click();
    fixture.detectChanges();

    expect(getStockTakes).toHaveBeenCalledTimes(2);
    expect(fixture.nativeElement.textContent).toContain('No hay conteos para estos filtros.');
    expect(fixture.nativeElement.textContent).not.toContain('No pudimos cargar las tomas de inventario');
  });

  it('shows a separate branch-load error and retries the branch request', async () => {
    permissions.hasPermission.mockReturnValue(true);
    let branchAttempts = 0;
    const api = { get: vi.fn((path: string) => path === '/branches' && ++branchAttempts === 1
      ? throwError(() => new Error('offline')) : of([])) };
    const inventory = { getStockTakes: vi.fn().mockReturnValue(of([])), createStockTake: vi.fn() };
    await TestBed.configureTestingModule({
      imports: [StockTakeListComponent],
      providers: [provideRouter([]), { provide: InventoryService, useValue: inventory }, { provide: ApiService, useValue: api }, { provide: PermissionService, useValue: permissions }]
    }).compileComponents();

    const fixture = TestBed.createComponent(StockTakeListComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No pudimos cargar las sucursales');
    expect(fixture.componentInstance.branchesError).toBe(true);
    const retry = [...fixture.nativeElement.querySelectorAll('button')].find((button) => button.textContent.includes('Reintentar'));
    retry.click();
    fixture.detectChanges();

    expect(api.get).toHaveBeenCalledTimes(3);
    expect(fixture.nativeElement.textContent).not.toContain('No pudimos cargar las sucursales');
    expect(fixture.componentInstance.branchesError).toBe(false);
  });

  it('hides and blocks stock-take creation for read-only inventory users', async () => {
    permissions.hasPermission.mockReturnValue(false);
    const createStockTake = vi.fn();
    await TestBed.configureTestingModule({
      imports: [StockTakeListComponent],
      providers: [
        provideRouter([]),
        { provide: InventoryService, useValue: { getStockTakes: vi.fn().mockReturnValue(of([])), createStockTake } },
        { provide: ApiService, useValue: { get: vi.fn().mockReturnValue(of([{ id: 'branch-1', name: 'Centro' }])) } },
        { provide: PermissionService, useValue: permissions }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(StockTakeListComponent);
    fixture.detectChanges();
    fixture.componentInstance.selectedBranch = 'branch-1';
    fixture.componentInstance.createNew();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Tienes acceso de consulta');
    expect(fixture.nativeElement.textContent).not.toContain('Nueva Toma');
    expect(createStockTake).not.toHaveBeenCalled();
  });

  it('selects a warehouse belonging to the branch before creating a count', async () => {
    permissions.hasPermission.mockReturnValue(true);
    const createStockTake = vi.fn().mockReturnValue(of({ id: 'take-1' }));
    const api = { get: vi.fn((url: string) => of(url === '/branches'
      ? [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }]
      : [{ id: 'wa', branch_id: 'a', is_default: true, name: 'A' },
         { id: 'wb', branch_id: 'b', is_default: true, name: 'B' }])) };
    await TestBed.configureTestingModule({
      imports: [StockTakeListComponent],
      providers: [provideRouter([]),
        { provide: InventoryService, useValue: { getStockTakes: () => of([]), createStockTake } },
        { provide: ApiService, useValue: api },
        { provide: PermissionService, useValue: permissions },
        { provide: SweetAlertService, useValue: { error: vi.fn(), success: vi.fn() } }
      ]
    }).compileComponents();
    const fixture = TestBed.createComponent(StockTakeListComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.selectBranch('a');
    expect(component.selectedWarehouse).toBe('wa');
    component.selectBranch('b');
    expect(component.selectedWarehouse).toBe('wb');
    component.selectedWarehouse = 'wa';
    component.createNew();
    expect(createStockTake).not.toHaveBeenCalled();
    component.selectedWarehouse = 'wb';
    component.createNew();
    expect(createStockTake).toHaveBeenCalledWith({ branch_id: 'b', warehouse_id: 'wb' });
  });
});
