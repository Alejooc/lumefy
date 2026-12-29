// Angular import
import { Component, inject, HostListener, DestroyRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { NavigationEnd, Router, RouterModule } from '@angular/router';

// Project import
import { SharedModule } from '../../shared/shared.module';
import { NavBarComponent } from './nav-bar/nav-bar.component';
import { NavigationComponent } from './navigation/navigation.component';
import { BreadcrumbComponent } from '../../shared/components/breadcrumb/breadcrumb.component';
import { BroadcastBannerComponent } from 'src/app/theme/shared/components/broadcast-banner/broadcast-banner.component';
import { ImpersonationBannerComponent } from 'src/app/theme/shared/components/impersonation-banner.component';
import { LayoutStateService } from '../../shared/service/layout-state.service';

@Component({
  selector: 'app-admin',
  imports: [CommonModule, SharedModule, NavigationComponent, NavBarComponent, RouterModule, BreadcrumbComponent, BroadcastBannerComponent, ImpersonationBannerComponent],
  templateUrl: './admin-layout.component.html',
  styleUrls: ['./admin-layout.component.scss']
})
export class AdminLayout {
  private layoutState = inject(LayoutStateService);

  constructor() {
    const subscription = inject(Router).events.subscribe(event => {
      if (event instanceof NavigationEnd && this.navCollapsedMob) {
        this.layoutState.closeNavCollapsedMob();
        requestAnimationFrame(() => document.querySelector<HTMLElement>('.page-wrapper')?.focus());
      }
    });
    inject(DestroyRef).onDestroy(() => subscription.unsubscribe());
    this.windowWidth = window.innerWidth;
  }

  // public props
  navCollapsed: boolean;
  windowWidth: number;

  get navCollapsedMob(): boolean {
    return this.layoutState.navCollapsedMob();
  }

  // public method
  navMobClick() {
    if (this.navCollapsedMob) { this.closeMenu(); return; }
    this.layoutState.openNavCollapsedMob();
    requestAnimationFrame(() => document.querySelector<HTMLElement>('app-navigation a.nav-link')?.focus());
  }

  @HostListener('document:keydown.escape')
  handleEscape() {
    if (this.navCollapsedMob) this.closeMenu();
  }

  closeMenu() {
    const wasOpen = this.navCollapsedMob;
    this.layoutState.closeNavCollapsedMob();
    if (wasOpen) requestAnimationFrame(() => document.getElementById('mobile-collapse1')?.focus());
  }
}
