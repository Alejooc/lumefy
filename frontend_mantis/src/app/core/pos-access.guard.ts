import { Injectable, inject } from '@angular/core';
import { CanActivate, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';

import { PosService } from './services/pos.service';
import { PermissionService } from './services/permission.service';

/** Blocks the POS route unless the company has the POS app enabled and the user can use it. */
@Injectable({ providedIn: 'root' })
export class PosAccessGuard implements CanActivate {
  private router = inject(Router);
  private pos = inject(PosService);
  private permissions = inject(PermissionService);

  canActivate() {
    const canManageSales = this.permissions.hasPermission('manage_sales');
    const canCreateSales = this.permissions.hasPermission('create_sales');
    const canUsePos = this.permissions.hasPermission('pos_access');
    if (!canManageSales && !(canCreateSales && canUsePos)) {
      this.router.navigate(['/access-denied'], { queryParams: { forbidden: 'pos_access' } });
      return of(false);
    }

    return this.pos.getConfig().pipe(
      map(() => true),
      catchError(() => {
        this.router.navigate(['/apps/store'], { queryParams: { unavailable: 'pos_module' } });
        return of(false);
      })
    );
  }
}
