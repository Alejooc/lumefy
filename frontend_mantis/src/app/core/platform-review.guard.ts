import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './services/auth.service';

export const platformReviewGuard: CanActivateFn = route => {
  if (route.queryParamMap.get('section') !== 'review' || inject(AuthService).currentUserValue?.is_superuser) {
    return true;
  }
  return inject(Router).createUrlTree(['/access-denied'], { queryParams: { forbidden: 'manage_saas' } });
};
