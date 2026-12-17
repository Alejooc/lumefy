import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { LogisticsBoardComponent } from './logistics-board.component';

describe('LogisticsBoardComponent loading states', () => {
  it('keeps board and warehouse-metric failures independent and retries metrics separately', async () => {
    const api = {
      get: vi.fn()
        .mockReturnValueOnce(of({ CONFIRMED: [], PICKING: [], PACKING: [], DISPATCHED: [] }))
        .mockReturnValueOnce(throwError(() => new Error('offline')))
        .mockReturnValueOnce(of([]))
    };
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api },
      { provide: SweetAlertService, useValue: {} },
      { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new LogisticsBoardComponent());
    component.loadBoard();
    expect(component.hasLoadedBoard).toBe(true);
    expect(component.boardLoadError).toBe('');
    expect(component.metricsLoadError).toBeTruthy();

    component.loadMetrics();
    expect(component.metricsLoadError).toBe('');
    expect(component.metrics).toEqual([]);
    expect(api.get).toHaveBeenCalledTimes(3);
  });
});
