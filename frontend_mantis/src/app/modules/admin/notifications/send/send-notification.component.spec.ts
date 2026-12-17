import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AdminService } from '../../admin.service';
import { SendNotificationComponent } from './send-notification.component';

describe('SendNotificationComponent recipient loading', () => {
  it('shows a retry for failed recipients and keeps broadcast available', async () => {
    const admin = {
      getUsers: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([
        { id: 'user-1', email: 'qa@example.test', full_name: 'QA User' }
      ]))
    };
    await TestBed.configureTestingModule({
      imports: [SendNotificationComponent],
      providers: [{ provide: AdminService, useValue: admin }]
    }).compileComponents();

    const fixture = TestBed.createComponent(SendNotificationComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Puedes reintentar o enviar a todos.');
    expect(fixture.nativeElement.querySelector('select[aria-label="Seleccionar Usuario"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(true);
    expect(admin.getUsers).toHaveBeenCalledWith('', true);

    fixture.nativeElement.querySelector('#targetAll').click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(false);
    fixture.nativeElement.querySelector('#targetAll').click();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[role="alert"] button').click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('select[aria-label="Seleccionar Usuario"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('qa@example.test');
    expect(fixture.nativeElement.querySelector('[role="alert"]')).toBeNull();
  });
});
