import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { IconService } from '@ant-design/icons-angular';
import { BehaviorSubject, Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AppMarketplaceService } from 'src/app/core/services/app-marketplace.service';
import { AuthService } from 'src/app/core/services/auth.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { NavigationItem } from '../navigation';
import { NavContentComponent } from './nav-content.component';

function links(items: NavigationItem[]): string[] {
  return items.flatMap(item => item.children ? links(item.children) : item.url ? [item.url] : []);
}

function render(permissions: string[]) {
  const currentUser = new BehaviorSubject<{ is_superuser: boolean } | null>({ is_superuser: false });
  const availability = new Subject<{slug: string; is_enabled: boolean}[]>();
  const hasPermission = (key: string) => currentUser.value?.is_superuser || permissions.includes(key);
  TestBed.configureTestingModule({
    imports: [NavContentComponent],
    providers: [
      provideRouter([]),
      { provide: AuthService, useValue: {
        currentUser, get currentUserValue() { return currentUser.value; },
        currentCompany: of({ name: 'Ejemplo', plan: 'Pro' })
      } },
      { provide: IconService, useValue: { addIcon: vi.fn() } },
      { provide: PermissionService, useValue: {
        hasPermission, hasAnyPermission: (keys: string[]) => keys.some(hasPermission)
      } },
      { provide: AppMarketplaceService, useValue: {
        getAvailability: () => availability, getInstalled: () => of([]), installedChanged$: new Subject<void>()
      } }
    ]
  });
  const fixture = TestBed.createComponent(NavContentComponent);
  fixture.detectChanges();
  return { currentUser, availability, fixture, urls: () => links(fixture.componentInstance.navigations) };
}

describe('Navigation by role', () => {
  it.each([
    { permissions: ['view_sales', 'manage_sales'], allowed: ['/sales', '/returns', '/invoices', '/logistics/board'], denied: ['/inventory', '/billing', '/admin/dashboard'] },
    { permissions: ['view_reports'], allowed: ['/reports'], denied: ['/sales', '/inventory', '/invoices'] },
    { permissions: ['manage_company'], allowed: ['/invoices'], denied: ['/sales', '/inventory', '/admin/dashboard'] },
    { permissions: ['manage_inventory'], allowed: ['/manufacturing', '/invoices'], denied: ['/inventory', '/sales'] },
    { permissions: ['view_inventory', 'manage_inventory', 'view_products'], allowed: ['/inventory', '/purchasing/requests', '/manufacturing', '/invoices'], denied: ['/sales', '/pos', '/admin/dashboard'] }
  ])('limits navigation for $permissions', ({ permissions, allowed, denied }) => {
    const { urls, availability } = render(permissions);
    availability.next([]);
    expect(urls()).toEqual(expect.arrayContaining(allowed));
    for (const url of denied) expect(urls()).not.toContain(url);
  });

  it('offers read-only inventory without billing or management actions', () => {
    const { fixture, urls, availability } = render(['view_inventory']);
    availability.error(new Error('offline'));
    expect(urls()).toEqual(expect.arrayContaining(['/inventory/warehouses', '/inventory/transfers', '/inventory/stock-take']));
    expect(urls()).not.toContain('/purchasing/requests');
    expect(fixture.nativeElement.querySelector('a[href="/billing"]')).toBeNull();
  });

  it('keeps the company settings accessible to managers without installed apps', () => {
    const { fixture, urls } = render(['manage_company']);
    expect(urls()).toContain('/billing');
    expect(urls()).not.toContain('/apps/admin');
    expect(fixture.nativeElement.textContent).toContain('Ver suscripción');
  });

  it('discards late tenant responses after switching to platform or signing out', () => {
    const { currentUser, availability, urls } = render(['view_storefront', 'pos_access']);
    expect(urls()).toEqual([]);
    availability.next([{ slug: 'pos_module', is_enabled: true }]);
    expect(urls()).toEqual(['/pos']);
    currentUser.next({ is_superuser: true });
    availability.next([{ slug: 'ecommerce', is_enabled: true }]);
    expect(urls()).toContain('/admin/dashboard');
    expect(urls()).not.toContain('/apps/ecommerce');
    expect(urls()).not.toContain('/pos');
    currentUser.next(null);
    expect(urls()).toEqual([]);
  });
});
