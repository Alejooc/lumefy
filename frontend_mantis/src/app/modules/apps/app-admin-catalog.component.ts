import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';

import { Component, ElementRef, OnInit, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { PanelFormActionsDirective, PanelSectionDirective, PanelToolbarDirective } from '../../theme/shared/components/panel-layout.directives';
import { AdminAppDefinition, AppMarketplaceService } from 'src/app/core/services/app-marketplace.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';

@Component({
  selector: 'app-app-admin-catalog',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, ReactiveFormsModule, RouterLink, PanelHeaderComponent, PanelFormActionsDirective, PanelSectionDirective, PanelToolbarDirective],
  templateUrl: './app-admin-catalog.component.html',
  styleUrl: './app-admin-catalog.component.scss'
})
export class AppAdminCatalogComponent implements OnInit {
  private fb = inject(FormBuilder);
  private appService = inject(AppMarketplaceService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private swal = inject(SweetAlertService);
  private host = inject(ElementRef<HTMLElement>);

  loading = false;
  saving = false;
  createError = '';
  createNotice = '';
  loadError = '';
  searchTerm = '';
  apps: AdminAppDefinition[] = [];
  pendingSlugs = new Set<string>();

  get filteredApps(): AdminAppDefinition[] {
    const query = this.searchTerm.trim().toLocaleLowerCase('es');
    return query ? this.apps.filter(app => `${app.name} ${app.slug} ${app.version}`.toLocaleLowerCase('es').includes(query)) : this.apps;
  }

  appForm = this.fb.group({
    slug: ['', [Validators.required, Validators.maxLength(80)]],
    name: ['', [Validators.required, Validators.maxLength(120)]],
    description: [''],
    category: ['Integraciones'],
    version: ['1.0.0', [Validators.required]],
    icon: ['appstore'],
    config_schema: ['{}'],
    default_config: ['{}'],
    is_active: [true]
  });

  ngOnInit(): void {
    if (!this.auth.currentUserValue?.is_superuser) {
      this.swal.error('Sin permiso', 'Solo super admin puede crear apps.');
      this.router.navigate(['/dashboard/default']);
      return;
    }
    this.reload();
  }

  reload(): void {
    this.loading = true;
    this.loadError = '';
    this.appService.adminGetCatalog(true).subscribe({
      next: (data) => {
        this.apps = data;
        this.loading = false;
      },
      error: () => {
        this.loading = false;
        this.loadError = 'No se pudo cargar el catálogo global.';
      }
    });
  }

  createApp(): void {
    if (this.saving) return;
    this.createError = '';
    this.createNotice = '';
    if (this.appForm.invalid) {
      this.appForm.markAllAsTouched();
      (this.host.nativeElement.querySelector('.ng-invalid[formcontrolname]') as HTMLElement | null)?.focus();
      return;
    }

    try {
      const payload = {
        ...this.appForm.getRawValue(),
        slug: (this.appForm.get('slug')?.value || '').trim().toLowerCase(),
        config_schema: JSON.parse(this.appForm.get('config_schema')?.value || '{}'),
        default_config: JSON.parse(this.appForm.get('default_config')?.value || '{}')
      };

      this.saving = true;
      this.appService.adminCreateApp(payload).subscribe({
        next: () => {
          this.saving = false;
          this.createNotice = 'App creada. Ya puedes gestionar su visibilidad.';
          this.swal.success('App creada', 'Ya puedes gestionar su visibilidad en el catálogo.');
          this.appForm.patchValue({
            slug: '',
            name: '',
            description: '',
            config_schema: '{}',
            default_config: '{}'
          });
          this.reload();
        },
        error: (err) => {
          this.saving = false;
          this.createError = typeof err?.error?.detail === 'string' ? err.error.detail : 'No se pudo crear la app. Tus datos se conservaron para reintentar.';
        }
      });
    } catch {
      this.saving = false;
      this.createError = 'El JSON de configuración no es válido. Revisa el esquema y los valores iniciales.';
    }
  }

  toggleListed(app: AdminAppDefinition): void {
    if (this.pendingSlugs.has(app.slug)) return;
    this.pendingSlugs.add(app.slug);
    this.appService.adminUpdateApp(app.slug, { is_listed: !app.is_listed }).subscribe({
      next: () => { this.pendingSlugs.delete(app.slug); this.reload(); },
      error: (err) => {
        this.pendingSlugs.delete(app.slug);
        this.swal.error('Error', err?.error?.detail || 'No se pudo actualizar estado.');
      }
    });
  }

  changeLifecycle(app: AdminAppDefinition): void {
    if (this.pendingSlugs.has(app.slug)) return;
    this.pendingSlugs.add(app.slug);
    this.appService.adminAppImpact(app.slug).subscribe({
      next: async impact => {
        const action = app.is_active ? 'suspend' : 'reactivate';
        const result = await this.swal.input({
          title: app.is_active ? 'Suspender app' : 'Reactivar disponibilidad',
          text: app.is_active ? `${impact.active_companies} empresas activas perderán acceso. Se pausarán conexiones y tareas pendientes.` : 'Las instalaciones anteriores requieren reactivación explícita.',
          input: 'textarea', inputLabel: 'Motivo', showCancelButton: true, confirmButtonText: 'Confirmar', cancelButtonText: 'Cancelar',
          inputValidator: value => value.trim().length >= 3 ? undefined : 'Indica un motivo de al menos 3 caracteres.'
        });
        if (!result.isConfirmed) { this.pendingSlugs.delete(app.slug); return; }
        this.appService.adminAppLifecycle(app.slug, action, String(result.value)).subscribe({
          next: () => { this.pendingSlugs.delete(app.slug); this.reload(); },
          error: err => {
            this.pendingSlugs.delete(app.slug);
            this.swal.error('Error', err?.error?.detail || 'No se pudo cambiar el estado.');
          }
        });
      },
      error: () => { this.pendingSlugs.delete(app.slug); this.swal.error('Error', 'No se pudo consultar el impacto.'); }
    });
  }
}
