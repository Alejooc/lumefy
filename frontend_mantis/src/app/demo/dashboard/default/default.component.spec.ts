import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { IconService } from '@ant-design/icons-angular';

import { ApiService } from 'src/app/core/services/api.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { AppMarketplaceService } from 'src/app/core/services/app-marketplace.service';
import { DashboardService } from 'src/app/core/services/dashboard.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { DefaultComponent } from './default.component';

describe('DefaultComponent role-aware dashboard', () => {
  async function renderWithPermissions(granted: string[], enabled = true) {
    const api = { get: vi.fn().mockReturnValue(of([])) };
    const dashboard = {
      getStats: vi.fn().mockReturnValue(of({
        cards: [], recent_orders: [], transactions: [],
        monthly_sales: { categories: [], series: [] },
        income_overview: { categories: [], series: [] }
      }))
    };
    const permissionService = {
      hasPermission: (permission: string) => granted.includes(permission),
      hasAnyPermission: (permissions: string[]) => permissions.some((permission) => granted.includes(permission))
    };
    await TestBed.configureTestingModule({
      imports: [DefaultComponent],
      providers: [
        { provide: ApiService, useValue: api },
        { provide: AuthService, useValue: { currentCompany: of({ name: 'Empresa de prueba' }) } },
        { provide: AppMarketplaceService, useValue: { getAvailability: () => of([{ slug: 'ecommerce', is_enabled: enabled }]) } },
        { provide: DashboardService, useValue: dashboard },
        { provide: PermissionService, useValue: permissionService },
        { provide: IconService, useValue: { addIcon: vi.fn() } },
        provideRouter([])
      ]
    }).compileComponents();

    return { api, dashboard, fixture: TestBed.createComponent(DefaultComponent) };
  }

  it('shows ecommerce setup to storefront managers without requesting restricted branches', async () => {
    const { api, dashboard, fixture } = await renderWithPermissions([
      'view_dashboard', 'manage_storefront', 'view_storefront', 'create_sales', 'view_sales'
    ]);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.get).toHaveBeenCalledTimes(1);
    expect(api.get).toHaveBeenCalledWith('/dashboard/onboarding');
    expect(dashboard.getStats).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('Configurar tienda online');
    expect(fixture.nativeElement.textContent).toContain('Crear cotización');
    expect(fixture.componentInstance.startupSteps.some((step) => step.route === '/apps/ecommerce/store')).toBe(true);
  });

  it('hides disabled apps and links blocked by a parent route', async () => {
    const { fixture } = await renderWithPermissions([
      'view_dashboard', 'manage_storefront', 'view_storefront', 'create_sales', 'manage_inventory'
    ], false);
    fixture.detectChanges();
    expect(fixture.componentInstance.startupSteps).toEqual([]);
    expect(fixture.nativeElement.textContent).not.toContain('Acciones frecuentes');
  });

  it('puts the first required setup step and its destination before dashboard filters', async () => {
    const { api, fixture } = await renderWithPermissions(['view_dashboard', 'manage_settings', 'manage_inventory', 'manage_sales']);
    api.get.mockReturnValue(of([
      { id: 'branch', done: false }, { id: 'warehouse', done: false }, { id: 'product', done: false },
      { id: 'price', done: false }, { id: 'first_sale', done: false }
    ]));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.priorityStep?.id).toBe('branch');
    expect(fixture.componentInstance.priorityRoute).toBe('/branches');
    expect(fixture.nativeElement.textContent).toContain('Prepara tu comercio');
    expect(fixture.nativeElement.textContent).toContain('Crear sucursal');
    expect(fixture.nativeElement.textContent).not.toContain('Continuar:');
    expect(fixture.nativeElement.querySelector('#dashboard-filters')).toBeNull();
    expect(fixture.nativeElement.querySelector('#dashboard-kpis')).toBeNull();
    expect(fixture.nativeElement.querySelector('#dashboard-charts')).toBeNull();
    expect(fixture.nativeElement.querySelector('#dashboard-recent-orders')).toBeNull();
  });

  it('returns active merchants to daily sales after core setup, even with optional steps pending', async () => {
    const { api, fixture } = await renderWithPermissions(['view_dashboard', 'manage_settings', 'manage_inventory', 'manage_sales']);
    api.get.mockReturnValue(of([
      { id: 'branch', done: true }, { id: 'warehouse', done: true }, { id: 'product', done: true },
      { id: 'price', done: true }, { id: 'first_sale', done: true }, { id: 'domain', done: false },
      { id: 'payments', done: false }
    ]));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.priorityStep).toBeNull();
    expect(fixture.componentInstance.priorityTitle).toBe('Tu operación de hoy');
    expect(fixture.componentInstance.priorityRoute).toBe('/sales');
    expect(fixture.nativeElement.querySelector('#dashboard-filters')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('#dashboard-charts')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('[aria-label="Período del resumen"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Mostrar 5 pasos completados');
    expect(fixture.nativeElement.textContent).not.toContain('Crear sucursal');
    fixture.nativeElement.querySelector('button[aria-expanded="false"]')?.click();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Crear sucursal');
  });

  it('opens pending orders with the actionable filter and keeps the POS action independent', async () => {
    const { dashboard, fixture } = await renderWithPermissions([
      'view_dashboard', 'view_sales', 'create_sales', 'pos_access'
    ]);
    dashboard.getStats.mockReturnValue(of({
      cards: [], recent_orders: [{ id: 'sale-pending', status_type: 'text-warning' }], transactions: [],
      monthly_sales: { categories: [], series: [] }, income_overview: { categories: [], series: [] }, alerts: []
    }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.priorityRoute).toBe('/pos');
    expect(fixture.componentInstance.priorityAction).toBe('Abrir punto de venta');
    expect(fixture.nativeElement.querySelector('.dashboard-priority a.btn-primary')?.getAttribute('href')).toBe('/pos');
    expect(fixture.nativeElement.querySelector('#dashboard-pending-orders a')?.getAttribute('href')).toBe('/sales?pending=1');
    expect(fixture.nativeElement.querySelector('#dashboard-pending-orders')).not.toBeNull();
  });

  it('puts operational alerts and pending orders before dashboard filters and setup', async () => {
    const { dashboard, fixture } = await renderWithPermissions(['view_dashboard', 'view_sales', 'view_inventory']);
    dashboard.getStats.mockReturnValue(of({
      cards: [], recent_orders: [{ id: 'sale-pending', status_type: 'text-warning' }], transactions: [],
      monthly_sales: { categories: [], series: [] }, income_overview: { categories: [], series: [] },
      alerts: [{ kind: 'stock', title: 'Existencias por reponer', detail: '1 producto.', count: 1, route: '/inventory/replenishment' }]
    }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const alertPosition = fixture.nativeElement.querySelector('[aria-label="Alertas de operación"]').compareDocumentPosition(
      fixture.nativeElement.querySelector('#dashboard-filters'));
    expect(alertPosition & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const pendingPosition = fixture.nativeElement.querySelector('#dashboard-pending-orders').compareDocumentPosition(
      fixture.nativeElement.querySelector('#dashboard-filters'));
    expect(pendingPosition & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('sets week and custom date filter modes without losing the selected period', async () => {
    const { fixture } = await renderWithPermissions(['view_dashboard', 'view_sales']);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    fixture.nativeElement.querySelector('[aria-label="Período del resumen"] button:nth-child(2)')?.click();
    fixture.detectChanges();
    expect(component.period).toBe('week');
    expect(component.dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(component.dateTo).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fixture.nativeElement.querySelector('input[aria-label="Fecha desde"]')).toBeNull();
    fixture.nativeElement.querySelector('[aria-label="Período del resumen"] button:nth-child(3)')?.click();
    fixture.detectChanges();
    expect(component.period).toBe('custom');
    expect(component.dateFrom).not.toBe('');
    expect(fixture.nativeElement.querySelector('input[aria-label="Fecha desde"]')).not.toBeNull();
  });

  it('shows tenant alerts with links to the permitted inventory and receivables worklists', async () => {
    const { dashboard, fixture } = await renderWithPermissions(['view_dashboard', 'view_inventory', 'manage_sales']);
    dashboard.getStats.mockReturnValue(of({
      cards: [], recent_orders: [], transactions: [], monthly_sales: { categories: [], series: [] },
      income_overview: { categories: [], series: [] },
      alerts: [
        { kind: 'stock', title: 'Existencias por reponer', detail: '2 productos.', count: 2, route: '/inventory/replenishment' },
        { kind: 'receivables', title: 'Cartera pendiente', detail: '1 factura · $125.00 por cobrar.', count: 1, route: '/invoices' }
      ]
    }));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const alertLinks = [...fixture.nativeElement.querySelectorAll('[aria-label="Alertas de operación"] a')];
    expect(alertLinks).toHaveLength(2);
    expect(alertLinks.map((link) => link.getAttribute('href'))).toEqual(['/inventory/replenishment', '/invoices?type=SALE']);
    expect(fixture.nativeElement.textContent).toContain('Cartera pendiente');
  });

  it('offers inventory to a limited employee without sending them to POS or restricted sales', async () => {
    const { api, fixture } = await renderWithPermissions(['view_dashboard', 'view_inventory']);
    api.get.mockReturnValue(of([
      { id: 'branch', done: true }, { id: 'warehouse', done: true }, { id: 'product', done: true },
      { id: 'price', done: true }, { id: 'first_sale', done: true }
    ]));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.componentInstance.priorityRoute).toBe('/inventory');
    expect(fixture.componentInstance.priorityAction).toBe('Revisar inventario');
    expect(fixture.nativeElement.querySelector('.dashboard-priority a')?.getAttribute('href')).toBe('/inventory');
    expect(fixture.nativeElement.textContent).not.toContain('Abrir punto de venta');
  });

  it('does not imply access to dashboard metrics from view_dashboard alone', async () => {
    const { api, dashboard, fixture } = await renderWithPermissions(['view_dashboard']);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.get).not.toHaveBeenCalled();
    expect(dashboard.getStats).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).toContain('no tiene permisos para ver estos indicadores');
    expect(fixture.nativeElement.textContent).not.toContain('Pedidos Recientes');
    expect(fixture.nativeElement.textContent).not.toContain('Ventas recientes');
  });

  it('retries onboarding without replacing an error with completed steps', async () => {
    const { api, fixture } = await renderWithPermissions(['view_dashboard', 'manage_inventory']);
    api.get.mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of([{ id: 'product', done: true }, { id: 'price', done: false }]));
    fixture.detectChanges();
    expect(fixture.componentInstance.onboardingError).toBe(true);
    expect(fixture.componentInstance.priorityTitle).toBe('No se pudo cargar tu avance');
    expect(fixture.componentInstance.priorityRoute).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Reintentar avance');
    fixture.componentInstance.loadOnboarding();
    fixture.detectChanges();
    expect(fixture.componentInstance.onboardingSteps.map(step => [step.id, step.done]))
      .toEqual([['product', true], ['price', false]]);
    expect(fixture.nativeElement.textContent).toContain('Pendiente');
  });
});
