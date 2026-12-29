import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AdminService } from '../../admin.service';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { NotificationTemplatesComponent } from './notification-templates.component';
import { NgForm } from '@angular/forms';
import { PanelDialogService } from 'src/app/theme/shared/services/panel-dialog.service';

describe('NotificationTemplatesComponent states', () => {
  it('focuses invalid fields and preserves the draft after a failed save', async () => {
    const admin = { getNotificationTemplates: vi.fn().mockReturnValue(of([])),
      createNotificationTemplate: vi.fn().mockReturnValue(throwError(() => new Error('offline'))) };
    const dialog = { dismissAll: vi.fn() };
    await TestBed.configureTestingModule({ imports: [NotificationTemplatesComponent], providers: [
      { provide: AdminService, useValue: admin }, { provide: PanelDialogService, useValue: dialog }
    ] }).compileComponents();
    const fixture = TestBed.createComponent(NotificationTemplatesComponent);
    const component = fixture.componentInstance;
    component.selectedTemplate = { name: 'Aviso QA', code: 'QA', title_template: 'Título', body_template: 'Mensaje' };
    const input = document.createElement('input');
    const formElement = document.createElement('form');
    input.className = 'ng-invalid';
    formElement.appendChild(input);
    document.body.appendChild(formElement);
    const focus = vi.spyOn(input, 'focus');
    const markAllAsTouched = vi.fn();
    component.saveTemplate({ invalid: true, control: { markAllAsTouched } } as unknown as NgForm, formElement);
    expect(markAllAsTouched).toHaveBeenCalled();
    expect(focus).toHaveBeenCalled();
    expect(admin.createNotificationTemplate).not.toHaveBeenCalled();
    component.saveTemplate({ invalid: false } as NgForm, formElement);
    expect(component.saveError).toContain('Conservamos el borrador');
    expect(component.selectedTemplate.name).toBe('Aviso QA');
    expect(component.saving).toBe(false);
    expect(dialog.dismissAll).not.toHaveBeenCalled();
    formElement.remove();
  });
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
