import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { LogisticsService } from '../logistics.service';
import { PackageTypesComponent } from './package-types.component';

describe('PackageTypesComponent loading states', () => {
  it('opens the native modal with an accessible title reference', async () => {
    const modal = { hasOpenModals: vi.fn().mockReturnValue(false), open: vi.fn() };
    await TestBed.configureTestingModule({ providers: [
      { provide: LogisticsService, useValue: {} },
      { provide: NgbModal, useValue: modal },
      { provide: SweetAlertService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new PackageTypesComponent());
    const template = {} as import('@angular/core').TemplateRef<unknown>;
    component.openModal(template);
    expect(modal.open).toHaveBeenCalledWith(template, {
      centered: true, scrollable: true, keyboard: true, windowClass: 'panel-dialog',
      ariaLabelledBy: 'package-type-modal-title'
    });
  });

  it('separates package-type load errors from a successful empty catalog', async () => {
    const logistics = { getPackageTypes: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: LogisticsService, useValue: logistics },
      { provide: NgbModal, useValue: {} },
      { provide: SweetAlertService, useValue: {} },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new PackageTypesComponent());
    component.loadTypes();
    expect(component.loadError).toBeTruthy();
    expect(component.hasLoaded).toBe(false);

    component.loadTypes();
    expect(component.loadError).toBe('');
    expect(component.hasLoaded).toBe(true);
    expect(component.packageTypes).toEqual([]);
  });
});
