import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { PermissionService } from '../../../core/services/permission.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { Role } from '../user.model';
import { UserService } from '../user.service';

type PermissionDef = {
  key: string;
  label: string;
  group: 'Empresa' | 'Canales' | 'Usuarios' | 'CRM' | 'Catalogo' | 'Inventario' | 'Ventas' | 'Reportes';
  dependsOn?: string[];
  hint?: string;
};

@Component({
  selector: 'app-role-management',
  templateUrl: './role-management.component.html',
  styleUrls: ['./role-management.component.scss'],
  standalone: false
})
export class RoleManagementComponent implements OnInit {
  private fb = inject(FormBuilder);
  private userService = inject(UserService);
  private swal = inject(SweetAlertService);
  private permissionService = inject(PermissionService);
  private router = inject(Router);

  roles: Role[] = [];
  roleSearch = '';
  rolePage = 0;
  readonly rolePageSize = 10;
  get filteredRoles(): Role[] {
    const term = this.roleSearch.trim().toLocaleLowerCase();
    return this.roles.filter(role => !term || [role.name, role.description || ''].join(' ').toLocaleLowerCase().includes(term));
  }
  get visibleRoles(): Role[] { return this.filteredRoles.slice(this.rolePage * this.rolePageSize, (this.rolePage + 1) * this.rolePageSize); }
  get rolePages(): number { return Math.max(1, Math.ceil(this.filteredRoles.length / this.rolePageSize)); }
  filterRoles(event: Event): void { this.roleSearch = (event.target as HTMLInputElement).value; this.rolePage = 0; }
  changeRolePage(delta: number): void { this.rolePage = Math.min(this.rolePages - 1, Math.max(0, this.rolePage + delta)); }
  loading = false;
  loadError = '';
  hasLoaded = false;
  saving = false;
  isEditMode = false;
  editingRoleId: string | null = null;
  private readonly frozenRoles = new Set(['ADMINISTRADOR', 'GERENCIA', 'GERENTE', 'SUPERVISOR', 'CAJA', 'LOGISTICA', 'INVENTARIO_COMPRAS', 'REPORTES']);

  permissionDefs: PermissionDef[] = [
    { key: 'manage_company', label: 'Gestionar perfil de empresa', group: 'Empresa' },
    { key: 'view_storefront', label: 'Ver resumen y estado de la tienda', group: 'Canales' },
    { key: 'manage_storefront', label: 'Gestionar tienda y envíos', group: 'Canales' },
    { key: 'manage_storefront_content', label: 'Gestionar contenido y diseño de tienda', group: 'Canales' },
    { key: 'manage_storefront_promotions', label: 'Gestionar cupones y promociones', group: 'Canales' },
    { key: 'manage_storefront_payments', label: 'Gestionar checkout y pasarelas de pago', group: 'Canales' },
    { key: 'manage_settings', label: 'Gestionar configuraciones operativas', group: 'Empresa', dependsOn: ['manage_company'] },
    { key: 'manage_users', label: 'Gestionar usuarios', group: 'Usuarios', dependsOn: ['manage_company'] },
    { key: 'view_dashboard', label: 'Ver dashboard', group: 'Reportes' },
    { key: 'view_products', label: 'Ver catalogo de productos', group: 'Catalogo' },
    { key: 'manage_inventory', label: 'Gestionar catalogo e inventario', group: 'Inventario' },
    { key: 'view_inventory', label: 'Ver inventario', group: 'Inventario' },
    { key: 'view_clients', label: 'Ver clientes y CRM', group: 'CRM' },
    { key: 'manage_clients', label: 'Gestionar clientes', group: 'CRM' },
    { key: 'create_sales', label: 'Crear ventas/cotizaciones', group: 'Ventas', dependsOn: ['view_sales'] },
    { key: 'view_sales', label: 'Ver ventas', group: 'Ventas' },
    { key: 'manage_sales', label: 'Gestionar estados de venta/logistica', group: 'Ventas', dependsOn: ['create_sales', 'view_sales'] },
    { key: 'pos_access', label: 'Acceso a punto de venta (POS)', group: 'Ventas', dependsOn: ['create_sales', 'view_sales'], hint: 'Recomendado para cajeros' },
    { key: 'view_reports', label: 'Ver reportes', group: 'Reportes', dependsOn: ['view_dashboard'] }
  ];

  groupedPermissions: { group: string; items: PermissionDef[] }[] = [];

  roleForm: FormGroup;

  constructor() {
    this.roleForm = this.fb.group({
      name: ['', [Validators.required, Validators.maxLength(64)]],
      description: [''],
      permissions: this.fb.group(
        this.permissionDefs.reduce((acc, item) => {
          acc[item.key] = [false];
          return acc;
        }, {} as Record<string, boolean[]>)
      )
    });
  }

  ngOnInit(): void {
    if (!this.permissionService.hasPermission('manage_company')) {
      this.swal.error('No tienes permisos para gestionar roles.');
      this.router.navigate(['/dashboard/default']);
      return;
    }
    this.groupedPermissions = this.buildGroupedPermissions();
    this.loadRoles();
  }

  loadRoles(): void {
    this.loading = true;
    this.loadError = '';
    this.userService.getRoles().subscribe({
      next: (roles) => {
        this.roles = roles;
        this.rolePage = Math.min(this.rolePage, this.rolePages - 1);
        this.hasLoaded = true;
        this.loading = false;
      },
      error: () => {
        this.loading = false;
        this.loadError = 'No se pudieron cargar los roles de la empresa.';
      }
    });
  }

  startCreate(): void {
    this.isEditMode = false;
    this.editingRoleId = null;
    this.roleForm.reset();
    this.clearPermissionChecks();
  }

  startEdit(role: Role): void {
    this.isEditMode = true;
    this.editingRoleId = role.id;
    this.roleForm.patchValue({
      name: role.name,
      description: role.description || ''
    });
    this.clearPermissionChecks();
    document.getElementById('panel-role-management-name')?.focus();

    if (role.permissions?.['all']) {
      this.selectAllPermissions(true);
      return;
    }

    const permissionGroup = this.roleForm.get('permissions') as FormGroup;
    Object.keys(role.permissions || {}).forEach((key) => {
      if (permissionGroup.get(key)) {
        permissionGroup.get(key)?.setValue(!!role.permissions?.[key]);
      }
    });
  }

  toggleAllPermissions(event: Event): void {
    const checked = (event.target as HTMLInputElement).checked;
    this.selectAllPermissions(checked);
  }

  saveRole(): void {
    if (this.roleForm.invalid) {
      this.roleForm.markAllAsTouched();
      return;
    }

    const permissionsRaw = this.buildNormalizedPermissions();
    const enabledPermissions = Object.entries(permissionsRaw).reduce((acc, [key, value]) => {
      if (value) acc[key] = true;
      return acc;
    }, {} as Record<string, boolean>);

    const payload: Partial<Role> = {
      name: this.roleForm.get('name')?.value,
      description: this.roleForm.get('description')?.value,
      permissions: enabledPermissions
    };

    this.saving = true;
    const request$ = this.isEditMode && this.editingRoleId
      ? this.userService.updateRole(this.editingRoleId, payload)
      : this.userService.createRole(payload);

    request$.subscribe({
      next: () => {
        this.saving = false;
        this.swal.success(this.isEditMode ? 'Rol actualizado' : 'Rol creado');
        this.loadRoles();
        this.startCreate();
      },
      error: (err) => {
        this.saving = false;
        this.swal.error(err?.error?.detail || 'No se pudo guardar el rol');
      }
    });
  }

  deleteRole(role: Role): void {
    if (role.permissions?.['all']) {
      this.swal.error('No puedes eliminar el rol administrador principal.');
      return;
    }

    this.swal.confirm('Eliminar rol', `Se eliminara el rol ${role.name}.`).then((result) => {
      if (!result.isConfirmed) return;
      this.userService.deleteRole(role.id).subscribe({
        next: () => {
          this.swal.success('Rol eliminado');
          this.loadRoles();
          if (this.editingRoleId === role.id) this.startCreate();
        },
        error: (err) => {
          this.swal.error(err?.error?.detail || 'No se pudo eliminar el rol');
        }
      });
    });
  }

  isAdminRole(role: Role): boolean {
    return !!role.permissions?.['all'];
  }

  isFrozenRole(role: Role): boolean {
    return this.frozenRoles.has((role.name || '').trim().toUpperCase());
  }

  private clearPermissionChecks(): void {
    this.selectAllPermissions(false);
  }

  private selectAllPermissions(value: boolean): void {
    const permissionGroup = this.roleForm.get('permissions') as FormGroup;
    Object.keys(permissionGroup.controls).forEach((key) => {
      permissionGroup.get(key)?.setValue(value);
    });
  }

  onPermissionChange(permissionKey: string): void {
    const permissionGroup = this.roleForm.get('permissions') as FormGroup;
    const control = permissionGroup.get(permissionKey);
    if (!control?.value) return;

    const def = this.permissionDefs.find((p) => p.key === permissionKey);
    for (const dep of def?.dependsOn || []) {
      permissionGroup.get(dep)?.setValue(true, { emitEvent: false });
    }
  }

  dependencyLabels(permissionKey: string): string[] {
    const def = this.permissionDefs.find((p) => p.key === permissionKey);
    return (def?.dependsOn || []).map((dep) => this.permissionDefs.find((p) => p.key === dep)?.label || dep);
  }

  private buildGroupedPermissions(): { group: string; items: PermissionDef[] }[] {
    const order = ['Empresa', 'Canales', 'Usuarios', 'Catalogo', 'Inventario', 'Ventas', 'Reportes'];
    const groups: Record<string, PermissionDef[]> = {};

    for (const permission of this.permissionDefs) {
      const key = (permission.group || '').trim() || 'Otros';
      if (!groups[key]) groups[key] = [];
      groups[key].push(permission);
    }

    return order
      .map((group) => ({ group, items: groups[group] || [] }))
      .filter((group) => group.items.length > 0);
  }

  private buildNormalizedPermissions(): Record<string, boolean> {
    const permissionGroup = this.roleForm.get('permissions') as FormGroup;
    const permissionsRaw = { ...(permissionGroup.value as Record<string, boolean>) };

    // Operational dependencies for consistent behavior across POS/Sales/Reports.
    if (permissionsRaw['pos_access']) {
      permissionsRaw['create_sales'] = true;
      permissionsRaw['view_sales'] = true;
    }
    if (permissionsRaw['create_sales']) {
      permissionsRaw['view_sales'] = true;
    }
    if (permissionsRaw['manage_sales']) {
      permissionsRaw['create_sales'] = true;
      permissionsRaw['view_sales'] = true;
    }
    if (permissionsRaw['view_reports']) {
      permissionsRaw['view_dashboard'] = true;
    }
    if (permissionsRaw['manage_users']) {
      permissionsRaw['manage_company'] = true;
    }
    if (permissionsRaw['manage_settings']) {
      permissionsRaw['manage_company'] = true;
    }
    if (
      permissionsRaw['manage_storefront'] ||
      permissionsRaw['manage_storefront_content'] ||
      permissionsRaw['manage_storefront_promotions'] ||
      permissionsRaw['manage_storefront_payments']
    ) {
      permissionsRaw['view_storefront'] = true;
    }

    return permissionsRaw;
  }
}
