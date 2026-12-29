import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from 'src/app/core/services/auth.service';
import { ApiService } from 'src/app/core/services/api.service';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { first } from 'rxjs/operators';


import { RouterModule } from '@angular/router';
import { ReactiveFormsModule, FormsModule } from '@angular/forms';
import { SharedModule } from 'src/app/theme/shared/shared.module';

@Component({
    selector: 'app-profile-edit',
    standalone: true,
    imports: [PanelHeaderComponent, SharedModule, RouterModule, ReactiveFormsModule, FormsModule],
    templateUrl: './profile-edit.component.html'
})
export class ProfileEditComponent implements OnInit {
    form: FormGroup;
    loading = false;
    saved = false;
    refreshError = '';
    saveError = '';
    passwordError = '';
    userId: string | null = null;

    private fb = inject(FormBuilder);
    private authService = inject(AuthService);
    private api = inject(ApiService);
    private router = inject(Router);

    constructor() {
        this.form = this.fb.group({
            full_name: ['', [Validators.required, Validators.pattern(/.*\S.*/)]],
            email: [{ value: '', disabled: true }], // Email usually not editable directly
            password: ['', [Validators.minLength(6)]], // Optional password change
            confirm_password: ['']
        });
    }

    ngOnInit() {
        this.authService.currentUser.pipe(first()).subscribe(user => {
            if (user) {
                this.userId = user.id;
                this.form.patchValue({
                    full_name: user.full_name,
                    email: user.email
                });
            }
        });
    }

    onSubmit() {
        if (this.loading || this.saved || !this.userId) return;
        this.passwordError = '';
        this.saveError = '';
        if (this.form.invalid) {
            this.form.markAllAsTouched();
            const control = this.form.get('full_name')?.invalid ? 'full_name' : 'password';
            document.getElementById('panel-profile-edit-' + control)?.focus();
            return;
        }

        const val = this.form.value;
        if ((val.password || val.confirm_password) && val.password !== val.confirm_password) {
            this.passwordError = 'Las contraseñas no coinciden.';
            document.getElementById('panel-profile-edit-confirm_password')?.focus();
            return;
        }

        this.loading = true;
        const payload: { full_name: string; password?: string } = {
            full_name: val.full_name.trim()
        };
        if (val.password) {
            payload.password = val.password;
        }

        this.api.put(`/users/${this.userId}`, payload, true).subscribe({
            next: () => {
                this.saved = true;
                this.form.markAsPristine();
                if (payload.password) {
                    this.loading = false;
                    this.form.reset();
                    void Swal.fire('Contraseña actualizada', 'Inicia sesión de nuevo con tu nueva contraseña.', 'success')
                        .then(() => this.authService.logout());
                    return;
                }
                this.refreshProfile();
            },
            error: (err) => {
                this.saveError = typeof err.error?.detail === 'string' ? err.error.detail : 'No se pudo actualizar el perfil. Inténtalo de nuevo.';
                this.loading = false;
            }
        });
    }

    refreshProfile(): void {
        this.loading = true;
        this.refreshError = '';
        this.authService.fetchMe().subscribe({
            next: () => {
                this.loading = false;
                void Swal.fire('Perfil actualizado', 'Los cambios se guardaron correctamente.', 'success');
                void this.router.navigate(['/profile/view']);
            },
            error: () => {
                this.loading = false;
                this.refreshError = 'El perfil se guardó, pero no se pudo actualizar la sesión. Reintenta la consulta.';
            }
        });
    }

    hasUnsavedChanges(): boolean { return this.form.dirty && !this.saved; }
}

