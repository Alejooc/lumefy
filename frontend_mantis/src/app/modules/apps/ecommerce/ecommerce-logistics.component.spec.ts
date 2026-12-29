import { TestBed } from '@angular/core/testing';
import { NgbModal } from '@ng-bootstrap/ng-bootstrap';
import { describe, expect, it, vi } from 'vitest';

import { EcommerceContextService } from '../../../core/services/ecommerce-context.service';
import { PermissionService } from '../../../core/services/permission.service';
import { StorefrontAdminService } from '../../../core/services/storefront-admin.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { EcommerceLogisticsComponent } from './ecommerce-logistics.component';

describe('EcommerceLogisticsComponent modal accessibility', () => {
  it('opens each logistics dialog with its visible title as the accessible name', () => {
    const modal = { hasOpenModals: vi.fn().mockReturnValue(false), open: vi.fn() };
    TestBed.configureTestingModule({ providers: [
      { provide: StorefrontAdminService, useValue: {} },
      { provide: EcommerceContextService, useValue: {} },
      { provide: PermissionService, useValue: {} },
      { provide: SweetAlertService, useValue: {} },
      { provide: NgbModal, useValue: modal }
    ] });
    const component = TestBed.runInInjectionContext(() => new EcommerceLogisticsComponent());
    const template = {} as never;

    component.openImportModal(template);
    component.openDestinationModal(template);
    component.openMethodModal(template);
    component.openRuleModal(template);

    expect(modal.open.mock.calls.map(([, options]) => options?.ariaLabelledBy)).toEqual([
      'shipping-import-modal-title',
      'shipping-destination-modal-title',
      'shipping-method-modal-title',
      'shipping-rule-modal-title'
    ]);
  });
});
