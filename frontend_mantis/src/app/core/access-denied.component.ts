import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

@Component({
  selector: 'app-access-denied',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="row justify-content-center py-5">
      <div class="col-xl-7 col-lg-9">
        <div class="card border-0 shadow-sm">
          <div class="card-body p-4 p-md-5 text-center">
            <i class="ti ti-lock text-warning" style="font-size: 2.5rem" aria-hidden="true"></i>
            <h2 class="h4 mt-3">No tienes acceso a esta sección</h2>
            <p class="text-muted mb-4">{{ message }}</p>
            <a class="btn btn-primary" routerLink="/profile">Volver a una sección autorizada · Mi perfil</a>
          </div>
        </div>
      </div>
    </div>
  `
})
export class AccessDeniedComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  message = 'Tu rol no tiene el permiso necesario. Si necesitas este acceso, solicita a la persona administradora de tu empresa que revise tus permisos.';

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((params) => {
      const permission = params.get('forbidden');
      const app = params.get('unavailable');
      if (permission) {
        const label = this.permissionLabel(permission);
        this.message = `Tu rol no tiene permiso para esta sección${label ? ` (${label})` : ''}. Solicita a la persona administradora de tu empresa que revise tus permisos.`;
      } else if (app) {
        this.message = `La aplicación “${app}” no está disponible para tu empresa o tu rol no permite abrirla.`;
      } else if (params.has('company')) {
        this.message = 'Tu usuario aún no está asociado a una empresa activa.';
      }
    });
  }

  private permissionLabel(code: string): string {
    const labels: Record<string, string> = {
      manage_sales: 'gestionar ventas', view_sales: 'ver ventas', create_sales: 'crear ventas',
      manage_company: 'gestionar la empresa', manage_users: 'gestionar usuarios',
      manage_inventory: 'gestionar inventario', view_inventory: 'ver inventario',
      manage_settings: 'gestionar configuración', manage_storefront: 'gestionar la tienda en línea',
      view_storefront: 'ver la tienda en línea', pos_access: 'acceder a caja'
    };
    return labels[code] || '';
  }
}
