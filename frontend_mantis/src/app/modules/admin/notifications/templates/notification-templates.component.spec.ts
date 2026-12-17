import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AdminService } from '../../admin.service';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { NotificationTemplatesComponent } from './notification-templates.component';

describe('NotificationTemplatesComponent states', () => {
  it('shows a clear empty state with an action to create the first template', async () => {
    const admin = { getNotificationTemplates: vi.fn().mockReturnValue(of([])) };
    await TestBed.configureTestingModule({
      imports: [NotificationTemplatesComponent],
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: NgbModal, useValue: { open: vi.fn() } }
      ]
    }).compileComponents();
    const fixture = TestBed.createComponent(NotificationTemplatesComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No hay plantillas todavía');
    expect(fixture.nativeElement.textContent).toContain('Crear primera plantilla');
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('button').length).toBe(1);
  });

  it('offers retry when loading fails', async () => {
    const admin = { getNotificationTemplates: vi.fn().mockReturnValue(throwError(() => new Error('offline'))) };
    await TestBed.configureTestingModule({
      imports: [NotificationTemplatesComponent],
      providers: [
        { provide: AdminService, useValue: admin },
        { provide: NgbModal, useValue: { open: vi.fn() } }
      ]
    }).compileComponents();
    const fixture = TestBed.createComponent(NotificationTemplatesComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('No se pudieron cargar las plantillas.');
    expect(fixture.nativeElement.querySelector('.btn-outline-danger').textContent).toContain('Reintentar');
    expect(admin.getNotificationTemplates).toHaveBeenCalledWith(true);
  });
});
