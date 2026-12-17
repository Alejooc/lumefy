import { ChangeDetectorRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '../../../core/services/api.service';
import { AuditService } from '../../../core/services/audit.service';
import { AuditListComponent } from './audit-list.component';

describe('AuditListComponent loading states', () => {
  it('exposes log and user-filter failures independently and retries logs', async () => {
    const api = { get: vi.fn().mockReturnValue(throwError(() => new Error('offline'))) };
    const audit = { getAuditLogs: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([])) };
    await TestBed.configureTestingModule({ providers: [
      { provide: ApiService, useValue: api },
      { provide: AuditService, useValue: audit },
      { provide: ChangeDetectorRef, useValue: { detectChanges: vi.fn() } }
    ] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new AuditListComponent());
    component.loadUsers();
    component.loadLogs();
    expect(component.usersLoadError).toBeTruthy();
    expect(component.logsLoadError).toBeTruthy();
    expect(component.hasLoadedLogs).toBe(false);

    component.loadLogs();
    expect(component.logsLoadError).toBe('');
    expect(component.hasLoadedLogs).toBe(true);
    expect(component.logs).toEqual([]);
  });
});
