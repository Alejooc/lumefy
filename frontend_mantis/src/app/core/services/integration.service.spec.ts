import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { ApiService } from './api.service';
import { IntegrationService } from './integration.service';

describe('IntegrationService catalog recovery', () => {
  it('leaves simulation and confirmation errors to the local recovery UI', () => {
    const api = { post: vi.fn().mockReturnValue(of({})) };
    TestBed.configureTestingModule({ providers: [{ provide: ApiService, useValue: api }] });
    const service = TestBed.inject(IntegrationService);
    service.simulateCatalogPlan('source-qa').subscribe();
    service.confirmCatalogPlan('source-qa', 'fingerprint').subscribe();
    expect(api.post).toHaveBeenNthCalledWith(1, '/integrations/sources/source-qa/catalog-plan', {}, undefined, true);
    expect(api.post).toHaveBeenNthCalledWith(2, '/integrations/sources/source-qa/catalog-plan/confirm',
      { configuration_fingerprint: 'fingerprint' }, undefined, true);
  });
});
