import { TestBed } from '@angular/core/testing';
import { NEVER, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { EcommerceContextService } from 'src/app/core/services/ecommerce-context.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { StorefrontAdminService } from 'src/app/core/services/storefront-admin.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';
import { EcommerceCollectionsComponent } from './ecommerce-collections.component';

describe('EcommerceCollectionsComponent saved rule recovery', () => {
  it('shows a retryable error and refuses to save when saved rules could not be loaded', async () => {
    const storefrontService = {
      getStorefronts: vi.fn().mockReturnValue(NEVER),
      getCollectionRules: vi.fn().mockReturnValue(throwError(() => new Error('offline'))),
      updateCollection: vi.fn(),
      createCollection: vi.fn()
    };
    await TestBed.configureTestingModule({
      imports: [EcommerceCollectionsComponent],
      providers: [
        { provide: StorefrontAdminService, useValue: storefrontService },
        { provide: EcommerceContextService, useValue: { resolveSelectedStorefront: () => '' } },
        { provide: PermissionService, useValue: { hasPermission: () => true } },
        { provide: SweetAlertService, useValue: { error: vi.fn(), warning: vi.fn() } }
      ]
    }).compileComponents();

    const fixture = TestBed.createComponent(EcommerceCollectionsComponent);
    const component = fixture.componentInstance;
    component.selectedStorefrontId = 'store-1';
    component.selectedCollectionId = 'collection-1';
    component.viewMode = 'detail';
    component.showConfigPanel = true;
    component.form.collection_mode = 'automated';
    component.loadCollectionRules('collection-1');
    fixture.detectChanges();

    expect(component.collectionRulesLoadError).toContain('No se pudieron cargar las reglas');
    expect(fixture.nativeElement.textContent).toContain('Reintentar');
    component.save();
    expect(storefrontService.updateCollection).not.toHaveBeenCalled();
    expect(component.saving).toBe(false);
  });
});
