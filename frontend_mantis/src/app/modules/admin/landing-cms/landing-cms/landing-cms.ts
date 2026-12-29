import { PanelTableDirective } from '../../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { LandingService, LandingConfig } from 'src/app/core/services/landing.service';
import Swal from 'src/app/theme/shared/services/panel-alert';

@Component({
  selector: 'app-landing-cms',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, FormsModule],
  templateUrl: './landing-cms.html',
  styleUrl: './landing-cms.scss',
})
export class LandingCmsComponent implements OnInit {
  private landingService = inject(LandingService);

  config: LandingConfig;
  isLoading = true;
  loadError = '';
  activeTab = 'hero';
  readonly tabs = [
    { id: 'hero', label: 'Portada' }, { id: 'features', label: 'Características' },
    { id: 'clients', label: 'Clientes' }, { id: 'settings', label: 'Configuración' }
  ];

  handleTabKey(event: KeyboardEvent, index: number): void {
    let next: number;
    if (event.key === 'ArrowRight') next = (index + 1) % this.tabs.length;
    else if (event.key === 'ArrowLeft') next = (index + this.tabs.length - 1) % this.tabs.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = this.tabs.length - 1;
    else return;
    event.preventDefault();
    this.activeTab = this.tabs[next].id;
    (event.currentTarget as HTMLElement).parentElement?.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
  }

  // Helper arrays for dynamic fields

  ngOnInit() {
    this.loadConfig();
  }

  loadConfig() {
    this.isLoading = true;
    this.loadError = '';
    this.landingService.getLandingConfig().subscribe({
      next: (data) => {
        this.config = data;
        this.isLoading = false;
      },
      error: () => {
        this.isLoading = false;
        this.loadError = 'No se pudo cargar la configuración guardada. No guardes cambios hasta volver a cargarla.';
      }
    });
  }

  saveConfig() {
    if (!this.config || this.isLoading || this.loadError) return;
    this.isLoading = true;
    this.landingService.updateLandingConfig(this.config).subscribe({
      next: (data) => {
        this.config = data;
        this.isLoading = false;
        Swal.fire({
          icon: 'success',
          title: 'Guardado',
          text: 'Landing page actualizada correctamente',
          timer: 1500,
          showConfirmButton: false
        });
      },
      error: () => {
        this.isLoading = false;
        Swal.fire('Error', 'No se pudo actualizar la landing page', 'error');
      }
    });
  }

  addFeature() {
    this.config.features.push({ title: 'Nueva Característica', description: 'Descripción...', icon: 'check-circle' });
  }

  removeFeature(index: number) {
    this.config.features.splice(index, 1);
  }

  addClient() {
    this.config.clients.push({ name: 'Nombre Cliente', logo_url: 'assets/images/logo.png' });
  }

  removeClient(index: number) {
    this.config.clients.splice(index, 1);
  }
}
