import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { SaleService } from '../../../core/services/sale.service';
import { LogisticsService } from '../logistics.service';
import { PackingComponent } from './packing.component';

describe('PackingComponent loading states', () => {
  it('keeps dispatch disabled until packages cover all prepared units', async () => {
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'sale-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: {} },
      { provide: LogisticsService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: NgbModal, useValue: {} }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new PackingComponent());
    const first = { id: 'line-1', product: { product_type: 'PRODUCT' }, quantity: 1, quantity_picked: 1 };
    const second = { id: 'line-2', product: { product_type: 'PRODUCT' }, quantity: 1, quantity_picked: 1 };
    component.sale = { items: [first, second] } as never;
    component.loaded.sale = true;
    component.loaded.packages = true;
    expect([component.packedUnits, component.preparedUnits, component.pendingPackingUnits, component.canFinishPacking]).toEqual([0, 2, 2, false]);
    component.packages = [{ items: [{ sale_item_id: 'line-2', quantity: 1 }] }] as never;
    expect([component.packedUnits, component.pendingPackingUnits, component.canFinishPacking]).toEqual([1, 1, false]);
    component.packages.push({ items: [{ sale_item_id: 'line-1', quantity: 1 }] } as never);
    expect([component.packedUnits, component.pendingPackingUnits, component.canFinishPacking]).toEqual([2, 0, true]);
  });

  it('keeps resource failures independent and does not treat missing package data as zero packed', async () => {
    const saleService = { getSale: vi.fn().mockReturnValue(throwError(() => new Error('offline'))) };
    const logistics = {
      getPackageTypes: vi.fn().mockReturnValue(of([])),
      getPackages: vi.fn().mockReturnValue(throwError(() => new Error('offline')))
    };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'sale-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: saleService },
      { provide: LogisticsService, useValue: logistics },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: NgbModal, useValue: {} }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new PackingComponent());
    component.saleId = 'sale-1';
    component.loadData();
    expect(component.loadErrors.sale).toBeTruthy();
    expect(component.loadErrors.packages).toBeTruthy();
    expect(component.loaded.packageTypes).toBe(true);
    expect(component.packageTypes).toEqual([]);
    expect(component.loaded.packages).toBe(false);
  });

  it('opens package creation with an accessible modal title', async () => {
    const modal = { open: vi.fn() };
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'sale-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: {} },
      { provide: LogisticsService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: NgbModal, useValue: modal }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new PackingComponent());
    const template = {} as import('@angular/core').TemplateRef<unknown>;
    component.createPackage(template);

    expect(modal.open).toHaveBeenCalledWith(template, {
      size: 'lg', ariaLabelledBy: 'packing-package-modal-title', keyboard: true
    });
  });

  it('ignores a second create-package submit while the first request is pending', async () => {
    const createPackage = vi.fn();
    await TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => 'sale-1' } } } },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: SaleService, useValue: {} },
      { provide: LogisticsService, useValue: { createPackage } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } },
      { provide: NgbModal, useValue: {} }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new PackingComponent());
    component.saleId = 'sale-1';
    component.savingPackage = true;
    component.onSubmitPackage();
    expect(createPackage).not.toHaveBeenCalled();
  });
});
