import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, UrlTree } from '@angular/router';
import { platformReviewGuard } from './platform-review.guard';
import { AuthService } from './services/auth.service';

describe('platformReviewGuard', () => {
  const route = (section: string) => ({ queryParamMap: { get: () => section } }) as unknown as ActivatedRouteSnapshot;
  const run = (section: string) => TestBed.runInInjectionContext(() => platformReviewGuard(route(section), {} as never));
  const denied = new UrlTree();
  beforeEach(() => TestBed.configureTestingModule({ providers: [
    { provide: AuthService, useValue: { currentUserValue: { is_superuser: false } } },
    { provide: Router, useValue: { createUrlTree: () => denied } }
  ] }));
  it('allows the developer workspace and denies platform review to a tenant', () => {
    expect(run('workspace')).toBe(true);
    expect(run('review')).toBe(denied);
  });
});
