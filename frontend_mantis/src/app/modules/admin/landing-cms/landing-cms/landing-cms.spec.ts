import { TestBed } from '@angular/core/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';
import { LandingService } from '../../../../core/services/landing.service';
import { LandingCmsComponent } from './landing-cms';

describe('LandingCmsComponent loading safety', () => {
  it('does not create or save a blank configuration after a failed load and supports retry', async () => {
    const config = {
      enabled: true,
      hero: { title: 'Guardado' },
      features: [],
      clients: [],
      social: {},
      contact: {},
      pricing_visible: true
    } as never;
    const service = {
      getLandingConfig: vi.fn().mockReturnValueOnce(throwError(() => new Error('offline'))).mockReturnValueOnce(of(config)),
      updateLandingConfig: vi.fn()
    };
    await TestBed.configureTestingModule({ providers: [{ provide: LandingService, useValue: service }] }).compileComponents();

    const component = TestBed.runInInjectionContext(() => new LandingCmsComponent());
    component.ngOnInit();
    expect(component.loadError).toBeTruthy();
    expect(component.config).toBeUndefined();
    component.saveConfig();
    expect(service.updateLandingConfig).not.toHaveBeenCalled();

    component.loadConfig();
    expect(component.config).toEqual(config);
    expect(component.loadError).toBe('');
  });
});
