import { PanelTableDirective } from '../../../../theme/shared/components/panel-table.directive';
import { PanelHeaderComponent } from '../../../../theme/shared/components/panel-header.component';
import { PanelLocalList } from '../../../../theme/shared/components/panel-local-list';
import { PanelPaginationComponent } from '../../../../theme/shared/components/panel-pagination.component';
import { Component, OnInit, TemplateRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { SharedModule } from 'src/app/theme/shared/shared.module';
import { AdminService, NotificationTemplate } from '../../admin.service';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { PanelDialogService } from 'src/app/theme/shared/services/panel-dialog.service';
import { FormsModule, NgForm } from '@angular/forms';
import { finalize } from 'rxjs';

@Component({
    selector: 'app-notification-templates',
    standalone: true,
    imports: [PanelTableDirective, PanelHeaderComponent, PanelPaginationComponent, CommonModule, SharedModule, FormsModule],
    templateUrl: './notification-templates.component.html',
    styleUrls: ['./notification-templates.component.scss']
})
export class NotificationTemplatesComponent implements OnInit {
    private adminService = inject(AdminService);
    private modalService = inject(PanelDialogService);

    templates: NotificationTemplate[] = [];
    readonly list = new PanelLocalList<NotificationTemplate>(item => item.name + ' ' + item.code + ' ' + item.type);
    loading = false;
    loadError = '';
    saving = false;
    saveError = '';

    selectedTemplate: Partial<NotificationTemplate> = {};

    ngOnInit() {
        this.loadTemplates();
    }

    loadTemplates() {
        this.loading = true;
        this.loadError = '';
        this.adminService.getNotificationTemplates(true).subscribe({
            next: (res) => {
                this.templates = res;
                this.list.setItems(res);
                this.loading = false;
            },
            error: () => {
                this.loading = false;
                this.loadError = 'No se pudieron cargar las plantillas.';
            }
        });
    }

    editTemplate(template: NotificationTemplate, content: TemplateRef<unknown>) {
        this.saveError = '';
        this.selectedTemplate = { ...template }; // Clone
        this.modalService.open(content, { size: 'lg', ariaLabelledBy: 'notification-template-modal-title' });
    }

    createTemplate(content: TemplateRef<unknown>) {
        this.saveError = '';
        this.selectedTemplate = {
            code: '',
            name: '',
            type: 'info',
            title_template: '',
            body_template: '',
            is_active: true
        };
        this.modalService.open(content, { size: 'lg', ariaLabelledBy: 'notification-template-modal-title' });
    }

    toggleActive(template: NotificationTemplate) {
        template.is_active = !template.is_active;
        this.adminService.updateNotificationTemplate(template.id, { is_active: template.is_active }).subscribe({
            next: () => {
                const status = template.is_active ? 'Activado' : 'Desactivado';
                Swal.fire('Actualizado', `Template ${status}`, 'success');
            },
            error: () => {
                template.is_active = !template.is_active; // Revert
                Swal.fire('Error', 'No se pudo actualizar', 'error');
            }
        });
    }

    saveTemplate(form: NgForm, element: HTMLFormElement) {
        if (this.saving) return;
        this.saveError = '';
        if (form.invalid) {
            form.control.markAllAsTouched();
            element.querySelector<HTMLElement>('input.ng-invalid, textarea.ng-invalid, select.ng-invalid')?.focus();
            return;
        }
        this.saving = true;
        const editing = !!this.selectedTemplate.id;
        const request = editing
            ? this.adminService.updateNotificationTemplate(this.selectedTemplate.id!, this.selectedTemplate)
            : this.adminService.createNotificationTemplate(this.selectedTemplate as Omit<NotificationTemplate, 'id'>);
        request.pipe(finalize(() => this.saving = false)).subscribe({
            next: (res) => {
                const index = this.templates.findIndex(t => t.id === res.id);
                if (index !== -1) this.templates[index] = res;
                else this.templates.push(res);
                this.list.setItems(this.templates);
                this.modalService.dismissAll();
                void Swal.fire('Guardado', editing ? 'Plantilla actualizada correctamente' : 'Plantilla creada correctamente', 'success');
            },
            error: (err: { error?: { detail?: string } }) => {
                this.saveError = err.error?.detail || 'No se pudo guardar la plantilla. Conservamos el borrador para reintentar.';
                const focusError = (remaining: number) => {
                    if (!element.isConnected) return;
                    const alert = element.querySelector<HTMLElement>('[role="alert"]');
                    if (alert) {
                        alert.focus();
                        alert.scrollIntoView?.({ block: 'nearest' });
                    } else if (remaining > 0) {
                        requestAnimationFrame(() => focusError(remaining - 1));
                    }
                };
                requestAnimationFrame(() => focusError(20));
            }
        });
    }

}
