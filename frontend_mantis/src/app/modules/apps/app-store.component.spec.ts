import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AppMarketplaceService } from '../../core/services/app-marketplace.service';
import { AuthService } from '../../core/services/auth.service';
import { PermissionService } from '../../core/services/permission.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { AppStoreComponent } from './app-store.component';

describe('Instalaciones fuera del catálogo', () => {
  it('normaliza búsquedas y descarta respuestas antiguas al recargar', () => {
    const first = new Subject<never[]>(), second = new Subject<never[]>();
    const service = { getCatalog: vi.fn().mockReturnValueOnce(first).mockReturnValueOnce(second), getInstalled: () => of([]) };
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
      { provide: Router, useValue: {} }, { provide: AppMarketplaceService, useValue: service },
      { provide: AuthService, useValue: { currentUserValue: {} } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: {} }
    ] });
    const store = TestBed.createComponent(AppStoreComponent).componentInstance;
    store.reload(); store.reload();
    second.next([{ slug: 'qa', name: 'Analítica', description: '', capabilities: [] }] as never);
    first.next([]);
    store.searchQuery = 'analitica';
    expect(store.filteredCatalog.map(app => app.slug)).toEqual(['qa']);
  });

  it('evita confirmar dos cambios de instalación al mismo tiempo', async () => {
    let resolveConfirm!: (value: { isConfirmed: boolean }) => void;
    const confirm = vi.fn().mockReturnValue(new Promise(resolve => { resolveConfirm = resolve; }));
    const install = vi.fn().mockReturnValue(new Subject());
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
      { provide: Router, useValue: {} }, { provide: AppMarketplaceService, useValue: { install } },
      { provide: AuthService, useValue: { currentUserValue: {} } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: { confirm } }
    ] });
    const store = TestBed.createComponent(AppStoreComponent).componentInstance;
    store.catalog = [{ slug: 'qa', name: 'QA', requested_scopes: [], version: '1', pricing_model: 'included' }] as never;
    const pending = store.install('qa');
    await store.install('qa');
    await store.uninstall('qa');
    expect(confirm).toHaveBeenCalledTimes(1);
    resolveConfirm({ isConfirmed: false });
    await pending;
    expect(install).not.toHaveBeenCalled();
    expect(store.actionBusy).toBe(false);
  });
  it('conserva la configuración sin exponer la app en Explorar ni duplicarla al volver al catálogo', () => {
    const router = { navigateByUrl: vi.fn() };
    const app = { slug: 'qa', name: 'Mi proveedor', is_enabled: true, setup_url: '/integrations', installed_version: '1' };
    const service = { getCatalog: vi.fn().mockReturnValue(of([])), getInstalled: () => of([app]) };
    TestBed.configureTestingModule({ providers: [
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
      { provide: Router, useValue: router },
      { provide: AppMarketplaceService, useValue: service },
      { provide: AuthService, useValue: { currentUserValue: {} } },
      { provide: PermissionService, useValue: { hasPermission: () => true } },
      { provide: SweetAlertService, useValue: {} }
    ] });
    const fixture = TestBed.createComponent(AppStoreComponent);
    const store = fixture.componentInstance;
    fixture.detectChanges();
    expect(store.resultCount).toBe(0);
    store.selectCategory('Ventas');
    fixture.nativeElement.querySelector('.view-switch button:nth-child(2)').click();
    fixture.detectChanges();
    expect(store.installedCount).toBe(1);
    expect(store.resultCount).toBe(1);
    expect(fixture.nativeElement.textContent).toContain(app.name);
    fixture.nativeElement.querySelector('.detail-actions button').click();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/integrations');
    store.searchQuery = 'otra';
    expect(store.resultCount).toBe(0);
    store.searchQuery = 'PROVEEDOR';
    app.is_enabled = false;
    store.reload();
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('En pausa');
    expect(fixture.nativeElement.querySelector('.detail-actions button')).toBeNull();
    service.getCatalog.mockReturnValue(of([app]));
    store.reload();
    expect(store.installationsOutsideCatalog).toHaveLength(0);
    expect(store.resultCount).toBe(1);
  });
});
