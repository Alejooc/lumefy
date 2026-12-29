import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, inject, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AuthService, MfaEnableResult, MfaSetup, MfaStatus } from 'src/app/core/services/auth.service';
import { BranchService } from 'src/app/core/services/branch.service';
import { SharedModule } from 'src/app/theme/shared/shared.module';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { first } from 'rxjs/operators';

@Component({
    selector: 'app-profile-view',
    standalone: true,
    imports: [PanelHeaderComponent, CommonModule, SharedModule, RouterModule, FormsModule],
    templateUrl: './profile-view.component.html',
    styleUrls: ['./profile-view.component.scss']
})
export class ProfileViewComponent implements OnInit {
    authService = inject(AuthService);
    private branches = inject(BranchService);
    user$ = this.authService.currentUser;
    company$ = this.authService.currentCompany;
    branchName = '';
    mfaStatus: MfaStatus | null = null;
    mfaSetup: MfaSetup | null = null;
    recoveryCodes: string[] = [];
    mfaCode = '';
    mfaLoading = false;
    mfaStatusLoading = false;
    mfaStatusError = '';

    ngOnInit() {
        this.user$.pipe(first()).subscribe(user => {
            if (user?.branch_id) {
                this.branches.getBranches(true).subscribe({
                    next: rows => this.branchName = rows.find(row => row.id === user.branch_id)?.name || '',
                    error: () => this.branchName = ''
                });
            }
            if (user?.is_superuser) {
                this.loadMfaStatus();
            }
        });
    }

    startMfaSetup() {
        this.mfaLoading = true;
        this.authService.setupMfa().subscribe({
            next: setup => {
                this.mfaSetup = setup;
                this.mfaLoading = false;
            },
            error: err => {
                this.mfaLoading = false;
                void Swal.fire('MFA', err.error?.detail || 'No se pudo iniciar la configuración.', 'error');
            }
        });
    }

    enableMfa() {
        if (!this.mfaCode.trim()) return;
        this.mfaLoading = true;
        this.authService.enableMfa(this.mfaCode.trim()).subscribe({
            next: (result: MfaEnableResult) => {
                this.mfaStatus = { enabled: true, configured: true, recovery_codes_remaining: result.recovery_codes.length };
                this.recoveryCodes = result.recovery_codes;
                this.mfaSetup = null;
                this.mfaCode = '';
                this.mfaLoading = false;
            },
            error: err => {
                this.mfaLoading = false;
                void Swal.fire('MFA', err.error?.detail || 'El código no es válido.', 'error');
            }
        });
    }

    disableMfa() {
        if (!this.mfaCode.trim()) return;
        this.mfaLoading = true;
        this.authService.disableMfa(this.mfaCode.trim()).subscribe({
            next: status => {
                this.mfaStatus = status;
                this.mfaCode = '';
                this.mfaLoading = false;
                void Swal.fire('MFA', 'MFA fue deshabilitado y las sesiones anteriores fueron revocadas.', 'success');
            },
            error: err => {
                this.mfaLoading = false;
                void Swal.fire('MFA', err.error?.detail || 'No se pudo deshabilitar MFA.', 'error');
            }
        });
    }

    async revokeSessions() {
        if (this.mfaLoading) return;
        const confirmation = await Swal.fire({
            title: '¿Revocar todas las sesiones?',
            text: 'Tendrás que iniciar sesión nuevamente en todos los dispositivos.',
            icon: 'warning', showCancelButton: true, confirmButtonText: 'Revocar sesiones',
            cancelButtonText: 'Cancelar', focusCancel: true
        });
        if (!confirmation.isConfirmed) return;
        this.mfaLoading = true;
        this.authService.revokeSessions().subscribe({
            next: () => {
                this.mfaLoading = false;
                void Swal.fire('Sesiones', 'Todas las sesiones fueron revocadas. Inicia sesión nuevamente.', 'success')
                    .then(() => this.authService.logout());
            },
            error: err => {
                this.mfaLoading = false;
                void Swal.fire('Sesiones', err.error?.detail || 'No se pudieron revocar las sesiones.', 'error');
            }
        });
    }

    loadMfaStatus() {
        if (this.mfaStatusLoading) return;
        this.mfaStatusLoading = true;
        this.mfaStatusError = '';
        this.authService.getMfaStatus().subscribe({
            next: status => { this.mfaStatus = status; this.mfaStatusLoading = false; },
            error: () => {
                this.mfaStatus = null;
                this.mfaStatusLoading = false;
                this.mfaStatusError = 'No se pudo consultar el estado de MFA.';
            }
        });
    }
}
