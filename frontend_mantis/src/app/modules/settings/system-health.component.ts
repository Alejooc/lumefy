import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { Component, OnDestroy, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { Router } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { AdminService, BroadcastConfig, SystemHealth } from 'src/app/modules/admin/admin.service'; // Use AdminService
import { AuthService } from 'src/app/core/services/auth.service';
import { NgApexchartsModule } from 'ng-apexcharts';
import {
  ApexNonAxisChartSeries,
  ApexPlotOptions,
  ApexChart,
  ApexFill,
  ApexStroke
} from 'ng-apexcharts';

export type ChartOptions = {
  series: ApexNonAxisChartSeries;
  chart: ApexChart;
  labels: string[];
  plotOptions: ApexPlotOptions;
  fill: ApexFill;
  stroke: ApexStroke;
};

@Component({
  selector: 'app-system-health',
  standalone: true,
  imports: [PanelActionDirective, PanelHeaderComponent, CommonModule, NgApexchartsModule, FormsModule],
  templateUrl: './system-health.component.html',
  styleUrl: './system-health.component.scss'
})
export class SystemHealthComponent implements OnInit, OnDestroy {
  private adminService = inject(AdminService);
  private authService = inject(AuthService);
  private router = inject(Router);
  private cdr = inject(ChangeDetectorRef); // Injected

  loading = false;
  errorMessage = '';
  healthData: SystemHealth | null = null;
  maintenanceEnabled = false;
  private refreshTimer: ReturnType<typeof setInterval> | null = null;

  // Broadcast
  broadcastMessage: BroadcastConfig = { message: '', type: 'info', is_active: false };
  broadcastLoaded = false;
  broadcastLoading = false;
  broadcastSaving = false;
  broadcastError = '';

  // Chart Options
  cpuChartOptions: Partial<ChartOptions>;
  memoryChartOptions: Partial<ChartOptions>;
  diskChartOptions: Partial<ChartOptions>;

  constructor() {
    this.initCharts();
  }

  ngOnInit(): void {
    const canAccess = !!this.authService.currentUserValue?.is_superuser;

    if (!canAccess) {
      this.router.navigate(['/dashboard/default']);
      return;
    }

    this.loadHealth();
    this.loadMaintenanceStatus();
    this.loadBroadcast();

    // Auto refresh every 30s
    this.refreshTimer = setInterval(() => {
      if (!this.loading) this.loadHealth();
    }, 30000);
  }

  ngOnDestroy(): void {
    if (this.refreshTimer) {
      clearInterval(this.refreshTimer);
    }
  }

  loadBroadcast() {
    this.broadcastLoading = true;
    this.broadcastError = '';
    this.adminService.getBroadcast().subscribe({
      next: res => {
        this.broadcastMessage = res;
        this.broadcastLoaded = true;
        this.broadcastLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        this.broadcastLoading = false;
        this.broadcastError = 'No se pudo cargar el anuncio global.';
        this.cdr.detectChanges();
      }
    });
  }

  saveBroadcast() {
    if (!this.broadcastLoaded || this.broadcastSaving) return;
    if (this.broadcastMessage.is_active && !this.broadcastMessage.message.trim()) {
      this.broadcastError = 'Escribe un mensaje para activar el anuncio.';
      document.getElementById('broadcast-message')?.focus();
      return;
    }
    this.broadcastError = '';
    this.broadcastSaving = true;
    this.adminService.setBroadcast({ ...this.broadcastMessage, message: this.broadcastMessage.message.trim() }).subscribe({
      next: () => {
        this.broadcastSaving = false;
        Swal.fire('Guardado', 'Anuncio global actualizado.', 'success');
        this.cdr.detectChanges();
      },
      error: () => {
        this.broadcastSaving = false;
        this.broadcastError = 'No se pudo guardar el anuncio. Reintenta sin perder los cambios.';
        this.cdr.detectChanges();
      }
    });
  }

  loadMaintenanceStatus() {
    this.adminService.getMaintenanceStatus().subscribe(status => {
      this.maintenanceEnabled = status.enabled;
      this.cdr.detectChanges(); // Detect changes
    });
  }

  toggleMaintenance(event: Event) {
    const target = event.target as HTMLInputElement;
    if (!target) return;
    const isChecked = target.checked;
    // Revert Checkbox state immediately to wait for confirmation
    target.checked = !isChecked;

    // Ask for confirmation
    const action = isChecked ? 'ACTIVAR' : 'DESACTIVAR';
    const text = isChecked
      ? 'Esto bloqueará el acceso a todos los usuarios excepto Super Admins.'
      : 'Los usuarios podrán volver a acceder al sistema.';
    const icon = isChecked ? 'warning' : 'info';

    Swal.fire({
      title: `¿${action} Modo Mantenimiento?`,
      text: text,
      icon: icon,
      showCancelButton: true,
      confirmButtonColor: isChecked ? '#d33' : '#3085d6',
      confirmButtonText: `Sí, ${action}`,
      cancelButtonText: 'Cancelar'
    }).then((result) => {
      if (result.isConfirmed) {
        this.loading = true;
        this.adminService.setMaintenanceStatus(isChecked).subscribe({
          next: (res) => {
            this.maintenanceEnabled = res.enabled;
            this.loading = false;
            // Update Checkbox visually
            target.checked = res.enabled;
            this.cdr.detectChanges(); // Detect changes

            Swal.fire(
              'Actualizado',
              `Modo Mantenimiento ${res.enabled ? 'ACTIVADO' : 'DESACTIVADO'}`,
              'success'
            );
          },
          error: () => {
            this.loading = false;
            Swal.fire('Error', 'No se pudo cambiar el estado.', 'error');
            this.cdr.detectChanges(); // Detect changes
          }
        });
      }
    });
  }

  loadHealth(): void {
    if (!this.authService.currentUserValue?.is_superuser) {
      return;
    }

    this.loading = true;
    this.adminService.getSystemHealth(true).subscribe({
      next: (data) => {
        this.errorMessage = '';
        this.healthData = data;
        this.updateCharts(data);
        this.loading = false;
        this.cdr.detectChanges(); // Detect changes
      },
      error: () => {
        this.loading = false;
        this.errorMessage = 'No se pudo obtener el estado del sistema.';
        this.cdr.detectChanges(); // Detect changes
      }
    });
  }

  updateCharts(data: SystemHealth) {
    const cpu = data.cpu?.percent ?? 0;
    const memory = data.memory?.percent ?? 0;
    const disk = data.disk?.percent ?? 0;

    this.cpuChartOptions.series = [cpu];
    this.memoryChartOptions.series = [memory];
    this.diskChartOptions.series = [disk];
  }

  initCharts() {
    const commonOptions: Partial<ChartOptions> = {
      chart: {
        type: 'radialBar',
        height: 250
      },
      plotOptions: {
        radialBar: {
          hollow: {
            size: '70%',
          },
          dataLabels: {
            show: true,
            name: { show: true },
            value: { show: true }
          }
        },
      },
      stroke: {
        lineCap: 'round'
      }
    };

    this.cpuChartOptions = { ...commonOptions, series: [0], labels: ['CPU'] };
    this.memoryChartOptions = { ...commonOptions, series: [0], labels: ['RAM'] };
    this.diskChartOptions = { ...commonOptions, series: [0], labels: ['Disco'] };
  }

  getUptimeString(seconds: number): string {
    const days = Math.floor(seconds / (3600 * 24));
    const hours = Math.floor(seconds % (3600 * 24) / 3600);
    const minutes = Math.floor(seconds % 3600 / 60);
    return `${days}d ${hours}h ${minutes}m`;
  }
}
