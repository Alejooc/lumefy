import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import Swal from 'sweetalert2';
import { SharedModule } from 'src/app/theme/shared/shared.module';
import { AdminService, AdminUser, ManualNotificationHistoryEntry, ManualNotificationPayload } from '../../admin.service';

@Component({
    selector: 'app-send-notification',
    standalone: true,
    imports: [SharedModule, FormsModule],
    templateUrl: './send-notification.component.html'
})
export class SendNotificationComponent implements OnInit {
    private adminService = inject(AdminService);

    loading = false;
    usersLoading = false;
    usersLoadError = '';
    recipientCount: number | null = null;
    recipientCountLoading = false;
    recipientCountError = '';
    history: ManualNotificationHistoryEntry[] = [];
    historyLoading = false;
    historyLoadError = '';
    sendError = '';
    confirmingBroadcast = false;
    historyLoaded = false;
    notification: ManualNotificationPayload = {
        target_all: false,
        user_id: null,
        title: '',
        message: '',
        type: 'info',
        link: ''
    };
    users: AdminUser[] = [];

    ngOnInit() {
        this.loadUsers();
        this.loadHistory();
    }

    loadUsers() {
        this.usersLoading = true;
        this.usersLoadError = '';
        this.adminService.getUsers('', true).subscribe({
            next: (res) => {
                this.users = res.filter(user => user.is_active && (user.role || user.is_superuser));
                this.usersLoading = false;
            },
            error: () => {
                this.usersLoading = false;
                this.usersLoadError = 'No se pudo cargar la lista. Reintenta para elegir una persona; el envío global sigue disponible.';
            }
        });
    }

    setTargetMode(mode: 'individual' | 'platform'): void {
        this.notification.target_all = mode === 'platform';
        this.sendError = '';
        if (mode === 'platform' && this.recipientCount === null && !this.recipientCountLoading) {
            this.loadRecipientCount();
        }
    }

    loadRecipientCount(): void {
        this.recipientCountLoading = true;
        this.recipientCountError = '';
        this.adminService.getManualNotificationRecipientCount(true).subscribe({
            next: result => {
                this.recipientCount = result.count;
                this.recipientCountLoading = false;
            },
            error: () => {
                this.recipientCountLoading = false;
                this.recipientCountError = 'No se pudo consultar la cantidad de destinatarios.';
            }
        });
    }

    loadHistory(): void {
        this.historyLoading = true;
        this.historyLoadError = '';
        this.adminService.getManualNotificationHistory(true).subscribe({
            next: entries => {
                this.history = entries;
                this.historyLoaded = true;
                this.historyLoading = false;
            },
            error: () => {
                this.historyLoading = false;
                this.historyLoadError = 'No se pudo cargar el historial de envíos.';
            }
        });
    }

    send() {
        if (this.loading || this.confirmingBroadcast) return;
        this.sendError = '';
        if (!this.notification.title || !this.notification.message) {
            Swal.fire('Completa el aviso', 'El título y el mensaje son obligatorios.', 'warning');
            return;
        }

        if (!this.notification.target_all && !this.notification.user_id) {
            Swal.fire('Selecciona el destinatario', 'Elige una persona o selecciona toda la plataforma.', 'warning');
            return;
        }

        if (this.notification.target_all) {
            this.confirmingBroadcast = true;
            void Swal.fire({
                title: 'Confirmar envío a toda la plataforma',
                text: this.recipientCount === null
                    ? 'El aviso se guardará para todas las cuentas activas con acceso. La cantidad no está disponible.'
                    : `El aviso se guardará para ${this.recipientCount} destinatarios activos de toda la plataforma.`,
                icon: 'warning',
                showCancelButton: true,
                confirmButtonText: 'Enviar aviso',
                cancelButtonText: 'Volver al borrador',
                focusCancel: true
            }).then(result => {
                this.confirmingBroadcast = false;
                if (result.isConfirmed) this.deliver();
            });
            return;
        }

        this.deliver();
    }

    private deliver(): void {
        if (this.loading) return;
        this.loading = true;
        this.adminService.sendManualNotification(this.notification).subscribe({
            next: (res) => {
                this.loading = false;
                void Swal.fire('Aviso enviado', res.message, 'success');
                this.notification = {
                    target_all: false,
                    user_id: null,
                    title: '',
                    message: '',
                    type: 'info',
                    link: ''
                };
                this.loadHistory();
            },
            error: () => {
                this.loading = false;
                this.sendError = 'No se pudo guardar el aviso. El borrador sigue disponible para reintentar.';
            }
        });
    }
}
