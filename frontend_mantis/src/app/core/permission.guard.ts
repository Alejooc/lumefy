import { Injectable, inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivate, Router, UrlTree } from '@angular/router';

import { PermissionService } from './services/permission.service';

/** Keeps tenant users from opening modules they cannot use by typing the URL. */
@Injectable({ providedIn: 'root' })
export class PermissionGuard implements CanActivate {
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);

  canActivate(route: ActivatedRouteSnapshot): boolean | UrlTree {
    const requiredPermission = route.data['requiredPermission'] as string | undefined;
    const requiredPermissions = route.data['requiredPermissions'] as string[] | undefined;
    const requiredAnyPermission = route.data['requiredAnyPermission'] as string[] | undefined;
    const hasPermissionPolicy = !!requiredPermission || !!requiredPermissions?.length || !!requiredAnyPermission?.length;
    const permitted = hasPermissionPolicy && (requiredPermissions?.length
      ? requiredPermissions.every((permission) => this.permissions.hasPermission(permission))
      : requiredPermission
      ? this.permissions.hasPermission(requiredPermission)
      : requiredAnyPermission
        ? this.permissions.hasAnyPermission(requiredAnyPermission)
        : false);
    if (permitted) {
      return true;
    }

    return this.router.createUrlTree(['/access-denied'], {
      queryParams: { forbidden: requiredPermission || requiredPermissions?.filter((permission) => !this.permissions.hasPermission(permission)).join(',') || requiredAnyPermission?.join(',') || 'configuration' }
    });
  }
}
