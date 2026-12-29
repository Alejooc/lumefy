import { TestBed } from '@angular/core/testing';
import { Subject, of, throwError } from 'rxjs';
import { AuthService } from '../../core/services/auth.service';
import { Opportunity, OpportunityService } from '../../core/services/opportunity.service';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { CrmPipelineComponent } from './crm-pipeline.component';

describe('CrmPipelineComponent', () => {
  it('uses the company currency and ignores an obsolete load after retry', () => {
    const previous = new Subject<Opportunity[]>();
    const latest = [{ id: 'new', name: 'Nuevo' } as Opportunity];
    let retry = false;
    const service = { list: vi.fn(stage => retry ? of(stage === 'NEW' ? latest : []) : previous) };
    TestBed.configureTestingModule({ providers: [
      { provide: OpportunityService, useValue: service },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: SweetAlertService, useValue: { error: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new CrmPipelineComponent());
    expect(component.currencyCode).toBe('COP');
    component.load();
    retry = true;
    component.load();
    previous.next([]);
    previous.complete();
    expect(component.opportunities).toEqual(latest);
    component.ngOnDestroy();
  });

  it('shows a recoverable load error and clears it when retry succeeds', () => {
    let retry = false;
    const service = { list: vi.fn(stage => retry
      ? of(stage === 'NEW' ? [{ id: 'recovered', name: 'Recuperada' } as Opportunity] : [])
      : throwError(() => new Error('offline'))) };
    TestBed.configureTestingModule({ providers: [
      { provide: OpportunityService, useValue: service },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: SweetAlertService, useValue: { error: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new CrmPipelineComponent());

    component.load();
    expect(component.loadError).toBe('No se pudo cargar el pipeline comercial.');
    expect(component.loading).toBe(false);

    retry = true;
    component.load();
    expect(component.loadError).toBe('');
    expect(component.opportunities[0].id).toBe('recovered');
    expect(component.loading).toBe(false);
    component.ngOnDestroy();
  });
});
