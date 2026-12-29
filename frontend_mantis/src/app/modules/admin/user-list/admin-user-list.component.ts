import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, OnDestroy, inject, ChangeDetectorRef } from '@angular/core';
import { Subscription } from 'rxjs';
import { CommonModule } from '@angular/common';
import { RouterModule, Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AdminService, AdminUser } from '../admin.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import { UserService } from '../../users/user.service';
import { AuthService } from 'src/app/core/services/auth.service';
import Swal from 'src/app/theme/shared/services/panel-alert';

@Component({
    selector: 'app-admin-user-list',
    standalone: true,
    imports: [PanelTableDirective, PanelHeaderComponent, CommonModule, RouterModule, SharedModule, FormsModule],
    templateUrl: './admin-user-list.component.html',
    styleUrls: ['./admin-user-list.component.scss']
})
export class AdminUserListComponent implements OnInit, OnDestroy {
    users: AdminUser[] = [];
    loading = false;
    loadError = '';
    hasLoaded = false;
    searchTerm = '';
    private request?: Subscription;

    private adminService = inject(AdminService);
    private userService = inject(UserService);
    private authService = inject(AuthService);
    private router = inject(Router);
    private cdr = inject(ChangeDetectorRef);

    ngOnInit() {
        this.loadUsers();
    }

    loadUsers() {
        this.request?.unsubscribe();
        this.loading = true;
        this.loadError = '';
        this.request = this.adminService.getUsers(this.searchTerm, true).subscribe({
            next: (data) => {
                this.users = data;
                this.hasLoaded = true;
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.loading = false;
                this.loadError = 'No se pudieron cargar los usuarios de la plataforma.';
                this.cdr.detectChanges();
            }
        });
    }

    ngOnDestroy() { this.request?.unsubscribe(); }

    impersonate(user: AdminUser) {
        Swal.fire({
            title: '¿Iniciar sesión como este usuario?',
            text: `Entrarás a la cuenta de ${user.full_name} (${user.email})`,
            input: 'textarea',
            inputLabel: 'Motivo de soporte',
            inputPlaceholder: 'Describe por qué necesitas acceder a este usuario',
            inputValidator: (value) => value?.trim().length >= 3
                ? undefined
                : 'Indica un motivo de al menos 3 caracteres.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#3085d6',
            cancelButtonColor: '#d33',
            confirmButtonText: 'Sí, entrar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.loading = true;
                this.adminService.impersonateUser(user.id, result.value.trim()).subscribe({
                    next: (res) => {
                        this.authService.startImpersonation(res.access_token).subscribe({
                            next: (impersonatedUser) => {
                                this.loading = false;
                                Swal.fire(
                                    'Sesión delegada iniciada',
                                    `Ahora estás operando como ${res.user.email}`,
                                    'success'
                                ).then(() => {
                                    this.router.navigate([impersonatedUser.is_superuser ? '/admin/dashboard' : '/dashboard/default']);
                                });
                            },
                            error: (err) => {
                                this.loading = false;
                                Swal.fire('Error', err.error?.detail || 'No se pudo cargar la sesión delegada', 'error');
                                this.cdr.detectChanges();
                            }
                        });
                    },
                    error: (err) => {
                        this.loading = false;
                        Swal.fire('Error', err.error?.detail || 'No se pudo iniciar sesión', 'error');
                        this.cdr.detectChanges();
                    }
                });
            }
        });
    }

    sendRecoveryEmail(user: AdminUser) {
        Swal.fire({
            title: '¿Enviar correo de recuperación?',
            text: `Se enviará un enlace para restablecer la contraseña a ${user.email}`,
            icon: 'info',
            showCancelButton: true,
            confirmButtonText: 'Sí, enviar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.userService.sendRecoveryEmail(user.id).subscribe({
                    next: () => {
                        Swal.fire('Enviado', 'El correo de recuperación ha sido enviado.', 'success');
                    },
                    error: (err) => {
                        console.error(err);
                        Swal.fire('Error', 'No se pudo enviar el correo.', 'error');
                    }
                });
            }
        });
    }
}
