import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import Swal from 'sweetalert2';
import { describe, expect, it, vi } from 'vitest';

import { AdminService } from '../../admin.service';
import { SendNotificationComponent } from './send-notification.component';

const initialHistory = [];

describe('SendNotificationComponent', () => {
  it('focuses and describes invalid fields without sending', async () => {
    const admin = { getUsers: vi.fn().mockReturnValue(of([])),
      getManualNotificationHistory: vi.fn().mockReturnValue(of([])), sendManualNotification: vi.fn() };
    await TestBed.configureTestingModule({ imports: [SendNotificationComponent],
      providers: [{ provide: AdminService, useValue: admin }] }).compileComponents();
    const fixture = TestBed.createComponent(SendNotificationComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.nativeElement.querySelector('button[type="submit"]').click();
    fixture.detectChanges();
    const title = fixture.nativeElement.querySelector('#notification-title');
    expect(document.activeElement).toBe(title);
    expect(title.getAttribute('aria-describedby')).toBe('notification-title-error');
    expect(admin.sendManualNotification).not.toHaveBeenCalled();
  });

  it('shows a retry for failed recipients and keeps platform sending available', async () => {
    const admin = {
      getUsers: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of([
        { id: 'user-1', email: 'qa@example.test', full_name: 'QA User', is_active: true, role: { name: 'Admin' } }
      ])),
      getManualNotificationHistory: vi.fn().mockReturnValue(of(initialHistory)),
      getManualNotificationRecipientCount: vi.fn().mockReturnValue(of({ count: 3 })),
      sendManualNotification: vi.fn().mockReturnValue(of({ message: 'Aviso enviado a 3 usuarios', target_count: 3 }))
    };
    await TestBed.configureTestingModule({
      imports: [SendNotificationComponent],
      providers: [{ provide: AdminService, useValue: admin }]
    }).compileComponents();

    const fixture = TestBed.createComponent(SendNotificationComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Reintenta para elegir una persona');
    expect(fixture.nativeElement.querySelector('#notificationUser')).toBeNull();
    fixture.nativeElement.querySelector('#targetPlatform').click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('3 destinatarios activos');
    expect(fixture.nativeElement.querySelector('button[type="submit"]').disabled).toBe(false);

    fixture.nativeElement.querySelector('#targetIndividual').click();
    fixture.detectChanges();
    fixture.nativeElement.querySelector('[role="alert"] button').click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#notificationUser')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('QA User');
    expect(admin.getUsers).toHaveBeenCalledWith('', true);
    expect(admin.getManualNotificationHistory).toHaveBeenCalledWith(true);
  });

  it('cancelling the platform confirmation preserves the draft and sends zero requests', async () => {
    const admin = {
      getUsers: vi.fn().mockReturnValue(of([])),
      getManualNotificationHistory: vi.fn().mockReturnValue(of([])),
      getManualNotificationRecipientCount: vi.fn().mockReturnValue(of({ count: 24 })),
      sendManualNotification: vi.fn()
    };
    const fire = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: false } as never);
    await TestBed.configureTestingModule({
      imports: [SendNotificationComponent],
      providers: [{ provide: AdminService, useValue: admin }]
    }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new SendNotificationComponent());
    component.ngOnInit();
    component.setTargetMode('platform');
    component.notification.title = 'Mantenimiento programado';
    component.notification.message = 'Volveremos pronto.';
    component.notification.link = '/dashboard/default';

    component.send();
    expect(fire).toHaveBeenCalledWith(expect.objectContaining({
      title: 'Confirmar envío a toda la plataforma',
      text: expect.stringContaining('24 destinatarios')
    }));
    await Promise.resolve();

    expect(admin.sendManualNotification).not.toHaveBeenCalled();
    expect(component.notification).toMatchObject({
      target_all: true, title: 'Mantenimiento programado',
      message: 'Volveremos pronto.', link: '/dashboard/default'
    });
    fire.mockRestore();
  });

  it('locks duplicate confirmations and refreshes the send history after success', async () => {
    const admin = {
      getUsers: vi.fn().mockReturnValue(of([])),
      getManualNotificationHistory: vi.fn()
        .mockReturnValueOnce(of([]))
        .mockReturnValueOnce(of([{ id: 'send-1', title: 'Aviso', message: 'Texto', target_name: 'Toda la plataforma',
          target_all: true, target_count: 2, type: 'info', created_at: '2026-12-17T10:00:00Z' }])),
      getManualNotificationRecipientCount: vi.fn().mockReturnValue(of({ count: 2 })),
      sendManualNotification: vi.fn().mockReturnValue(of({ message: 'Aviso enviado a 2 usuarios', target_count: 2 }))
    };
    const fire = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true } as never);
    await TestBed.configureTestingModule({
      imports: [SendNotificationComponent],
      providers: [{ provide: AdminService, useValue: admin }]
    }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new SendNotificationComponent());
    component.ngOnInit();
    component.setTargetMode('platform');
    component.notification.title = 'Aviso';
    component.notification.message = 'Texto';

    component.send();
    component.send();
    await Promise.resolve();

    expect(admin.sendManualNotification).toHaveBeenCalledTimes(1);
    expect(admin.sendManualNotification).toHaveBeenCalledWith(expect.objectContaining({ target_all: true, title: 'Aviso' }));
    expect(admin.getManualNotificationHistory).toHaveBeenCalledTimes(2);
    expect(component.history[0].target_count).toBe(2);
    fire.mockRestore();
  });

  it('keeps an individual draft after a failure and retries without losing its recipient', async () => {
    const admin = {
      getUsers: vi.fn().mockReturnValue(of([
        { id: 'user-1', email: 'qa@example.test', full_name: 'QA User', is_active: true, role: { name: 'Admin' } }
      ])),
      getManualNotificationHistory: vi.fn().mockReturnValue(of([])),
      sendManualNotification: vi.fn()
        .mockReturnValueOnce(throwError(() => new Error('offline')))
        .mockReturnValueOnce(of({ message: 'Aviso enviado a 1 usuario', target_count: 1 }))
    };
    const fire = vi.spyOn(Swal, 'fire').mockResolvedValue({ isConfirmed: true } as never);
    await TestBed.configureTestingModule({
      imports: [SendNotificationComponent],
      providers: [{ provide: AdminService, useValue: admin }]
    }).compileComponents();
    const component = TestBed.runInInjectionContext(() => new SendNotificationComponent());
    component.notification = { target_all: false, user_id: 'user-1', title: 'Aviso', message: 'Texto', type: 'info', link: '' };

    component.send();
    expect(component.sendError).toContain('El borrador sigue disponible');
    expect(component.notification.user_id).toBe('user-1');
    component.send();

    expect(admin.sendManualNotification).toHaveBeenCalledTimes(2);
    expect(admin.sendManualNotification).toHaveBeenNthCalledWith(1, expect.objectContaining({ user_id: 'user-1' }));
    expect(admin.sendManualNotification).toHaveBeenNthCalledWith(2, expect.objectContaining({ user_id: 'user-1' }));
    fire.mockRestore();
  });
});
