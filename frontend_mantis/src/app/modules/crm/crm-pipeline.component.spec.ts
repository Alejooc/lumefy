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
    const service = { list: vi.fn().mockReturnValueOnce(previous).mockReturnValueOnce(of(latest)) };
    TestBed.configureTestingModule({ providers: [
      { provide: OpportunityService, useValue: service },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: SweetAlertService, useValue: { error: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new CrmPipelineComponent());
    expect(component.currencyCode).toBe('COP');
    component.load();
    component.load();
    previous.next([]);
    expect(component.opportunities).toEqual(latest);
    component.ngOnDestroy();
  });

  it('shows a recoverable load error and clears it when retry succeeds', () => {
    const service = { list: vi.fn()
      .mockReturnValueOnce(throwError(() => new Error('offline')))
      .mockReturnValueOnce(of([{ id: 'recovered', name: 'Recuperada' } as Opportunity])) };
    TestBed.configureTestingModule({ providers: [
      { provide: OpportunityService, useValue: service },
      { provide: AuthService, useValue: { currentCompanyValue: { currency: 'COP' } } },
      { provide: SweetAlertService, useValue: { error: vi.fn() } }
    ] });
    const component = TestBed.runInInjectionContext(() => new CrmPipelineComponent());

    component.load();
    expect(component.loadError).toBe('No se pudo cargar el pipeline comercial.');
    expect(component.loading).toBe(false);

    component.load();
    expect(component.loadError).toBe('');
    expect(component.opportunities[0].id).toBe('recovered');
    expect(component.loading).toBe(false);
    component.ngOnDestroy();
  });
});
