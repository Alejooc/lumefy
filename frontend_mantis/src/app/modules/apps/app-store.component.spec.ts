import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { AppMarketplaceService } from '../../core/services/app-marketplace.service';
import { AuthService } from '../../core/services/auth.service';
import { PermissionService } from '../../core/services/permission.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { AppStoreComponent } from './app-store.component';

describe('Instalaciones fuera del catálogo', () => {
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
