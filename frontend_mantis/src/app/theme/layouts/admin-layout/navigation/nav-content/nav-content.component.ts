// Angular import
import { Component, OnInit, inject, output } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, catchError, map, merge, of, switchMap } from 'rxjs';
import { Location, LocationStrategy } from '@angular/common';
import { RouterModule } from '@angular/router';

// project import
import { NavigationItem, NavigationItems } from '../navigation';
import { environment } from 'src/environments/environment';

import { NavGroupComponent } from './nav-group/nav-group.component';

// icon
import { IconService } from '@ant-design/icons-angular';
import {
  DashboardOutline,
  CreditCardOutline,
  LoginOutline,
  QuestionOutline,
  ChromeOutline,
  FontSizeOutline,
  ProfileOutline,
  BgColorsOutline,
  AntDesignOutline,
  FileTextOutline,
  ShopOutline,
  AppstoreOutline,
  SettingOutline,
  ShoppingCartOutline,
  GoldOutline,
  DatabaseOutline,
  TeamOutline,
  TagsOutline,
  CalculatorOutline,
  SolutionOutline,
  BarChartOutline,
  UserOutline,
  AuditOutline,
  BankOutline,
  ColumnWidthOutline,
  RocketOutline,
  SafetyCertificateOutline,
  BellOutline,
  CarryOutOutline,
  ContainerOutline,
  FileSearchOutline,
  LayoutOutline,
  RollbackOutline,
  BarcodeOutline,
  CloudDownloadOutline,
  FileDoneOutline,
  GlobalOutline,
  HomeOutline,
  LineChartOutline,
  MenuOutline,
  PictureOutline,
  SnippetsOutline,
  ToolOutline,
  TruckOutline
} from '@ant-design/icons-angular/icons';
import { NgScrollbarModule } from 'ngx-scrollbar';
import { PermissionService } from '../../../../../core/services/permission.service';
import { AuthService, Company } from '../../../../../core/services/auth.service';
import { AppAvailability, AppMarketplaceService, InstalledApp } from 'src/app/core/services/app-marketplace.service';
import { APP_NAVIGATION_RULES, getVisibleNavIds } from 'src/app/core/apps/app-registry';

@Component({
  selector: 'app-nav-content',
  imports: [RouterModule, NavGroupComponent, NgScrollbarModule],
  templateUrl: './nav-content.component.html',
  styleUrls: ['./nav-content.component.scss']
})
export class NavContentComponent implements OnInit {
  private location = inject(Location);
  private locationStrategy = inject(LocationStrategy);
  private iconService = inject(IconService);
  private permissionService = inject(PermissionService);
  private authService = inject(AuthService);
  private appsService = inject(AppMarketplaceService);

  // public props
  NavCollapsedMob = output();

  navigations: NavigationItem[];

  // version
  title = 'Lumefy';
  currentApplicationVersion = environment.appVersion;

  navigation = NavigationItems;
  currentCompany: Company | null = null;
  windowWidth = window.innerWidth;
  get canViewBilling(): boolean {
    return !!this.authService.currentUserValue && !this.authService.currentUserValue.is_superuser &&
      this.permissionService.hasPermission('manage_company');
  }

  // Constructor
  constructor() {
    this.iconService.addIcon(
      ...[
        DashboardOutline,
        CreditCardOutline,
        FontSizeOutline,
        LoginOutline,
        ProfileOutline,
        BgColorsOutline,
        AntDesignOutline,
        ChromeOutline,
        QuestionOutline,
        FileTextOutline,
        ShopOutline,
        AppstoreOutline,
        SettingOutline,
        ShoppingCartOutline,
        GoldOutline,
        DatabaseOutline,
        TeamOutline,
        TagsOutline,
        CalculatorOutline,
        SolutionOutline,
        BarChartOutline,
        UserOutline,
        AuditOutline,
        BankOutline,
        ColumnWidthOutline,
        RocketOutline,
        SafetyCertificateOutline,
        BellOutline,
        CarryOutOutline,
        ContainerOutline,
        FileSearchOutline,
        LayoutOutline,
        RollbackOutline,
        BarcodeOutline,
        CloudDownloadOutline,
        FileDoneOutline,
        GlobalOutline,
        HomeOutline,
        LineChartOutline,
        MenuOutline,
        PictureOutline,
        SnippetsOutline,
        ToolOutline,
        TruckOutline
      ]
    );
    this.navigations = [];
    this.authService.currentCompany.pipe(takeUntilDestroyed()).subscribe(company => {
      this.currentCompany = company;
    });
    merge(this.authService.currentUser, this.appsService.installedChanged$).pipe(
      switchMap(() => this.buildNavigation()),
      takeUntilDestroyed()
    ).subscribe(items => { this.navigations = items; });
  }

  // Life cycle events
  ngOnInit() {
    if (this.windowWidth < 1025) {
      (document.querySelector('.coded-navbar') as HTMLDivElement)?.classList.add('menupos-static');
    }

  }

  fireOutClick() {
    let current_url = this.location.path();
    const baseHref = this.locationStrategy.getBaseHref();
    if (baseHref) {
      current_url = baseHref + this.location.path();
    }
    const link = "a.nav-link[ href='" + current_url + "' ]";
    const ele = document.querySelector(link);
    if (ele !== null && ele !== undefined) {
      const parent = ele.parentElement;
      const up_parent = parent?.parentElement?.parentElement;
      const last_parent = up_parent?.parentElement;
      if (parent?.classList.contains('coded-hasmenu')) {
        parent.classList.add('coded-trigger');
        parent.classList.add('active');
      } else if (up_parent?.classList.contains('coded-hasmenu')) {
        up_parent.classList.add('coded-trigger');
        up_parent.classList.add('active');
      } else if (last_parent?.classList.contains('coded-hasmenu')) {
        last_parent.classList.add('coded-trigger');
        last_parent.classList.add('active');
      }
    }
  }

  navMob() {
    if (this.windowWidth < 1025 && document.querySelector('app-navigation.coded-navbar').classList.contains('mob-open')) {
      this.NavCollapsedMob.emit();
    }
  }

  private buildNavigation() {
    this.navigations = [];
    const user = this.authService.currentUserValue;
    if (!user) return EMPTY;

    const base = this.filterNavigation(NavigationItems).filter(item => item.type === 'group');
    if (user.is_superuser) return of(base);

    // Keep ordinary links usable even while app availability is loading.
    this.navigations = this.removeEmptyNavigationGroups(this.applyAppAvailability(base, []));
    const menu = this.permissionService.hasPermission('manage_company')
      ? this.appsService.getInstalled().pipe(map(apps => this.attachInstalledApps(base, apps)))
      : this.appsService.getAvailability().pipe(map(apps => this.applyAppAvailability(base, apps)));
    return menu.pipe(
      map(items => this.removeEmptyNavigationGroups(items)),
      catchError(() => EMPTY)
    );
  }

  private attachInstalledApps(items: NavigationItem[], installed: InstalledApp[]): NavigationItem[] {
    const visibleAppNavIds = getVisibleNavIds(installed);
    const allAppNavIds = new Set(APP_NAVIGATION_RULES.flatMap((rule) => rule.navIds));

    return items.map((item) => {
      if (item.id === 'apps-platform') {
        const children = [...(item.children || [])];
        const index = children.findIndex((child) => child.id === 'apps-installed');
        const installedChildren = installed
          .filter((app) => app.is_enabled)
          .map((app) => ({
            id: `app-installed-${app.slug}`,
            title: app.name,
            type: 'item' as const,
            url: app.setup_url || `/apps/installed/${app.slug}`,
            classes: 'nav-item',
            icon: 'appstore',
            breadcrumbs: false,
            permissions: ['manage_company']
          }));

        if (index >= 0) {
          children[index] = {
            ...children[index],
            children: installedChildren
          };
        } else {
          children.push({
            id: 'apps-installed',
            title: 'Mis aplicaciones',
            type: 'collapse',
            icon: 'appstore',
            children: installedChildren
          });
        }
        return { ...item, children };
      }
      if (item.children) {
        const filteredChildren = this.attachInstalledApps(item.children, installed).filter((child) => {
          const matchingRule = visibleAppNavIds.has(child.id);
          const isAppBoundNavItem = allAppNavIds.has(child.id);
          if (isAppBoundNavItem) {
            return matchingRule;
          }
          return true;
        });
        return { ...item, children: filteredChildren };
      }
      return item;
    });
  }

  private applyAppAvailability(items: NavigationItem[], availability: AppAvailability[]): NavigationItem[] {
    const visibleAppNavIds = getVisibleNavIds(availability);
    const allAppNavIds = new Set(APP_NAVIGATION_RULES.flatMap((rule) => rule.navIds));

    return items.map((item) => {
      if (!item.children) {
        return item;
      }
      return {
        ...item,
        children: this.applyAppAvailability(item.children, availability).filter((child) => {
          return !allAppNavIds.has(child.id) || visibleAppNavIds.has(child.id);
        })
      };
    });
  }

  private removeEmptyNavigationGroups(items: NavigationItem[]): NavigationItem[] {
    return items.reduce((result, item) => {
      const nextItem = item.children
        ? { ...item, children: this.removeEmptyNavigationGroups(item.children) }
        : item;
      if ((nextItem.type === 'group' || nextItem.type === 'collapse') && nextItem.children?.length === 0) {
        return result;
      }
      result.push(nextItem);
      return result;
    }, [] as NavigationItem[]);
  }

  private filterNavigation(items: NavigationItem[]): NavigationItem[] {
    const user = this.authService.currentUserValue;
    const isSuperUser = user?.is_superuser;

    return items.reduce((acc, item) => {
      if (isSuperUser && item.id === 'apps-store') {
        return acc;
      }

      // Top-level group filtering (only for groups, NOT their children)
      if (item.type === 'group') {
        // Superuser: only show Admin + Apps groups
        if (isSuperUser && !['admin', 'apps-platform'].includes(item.id)) {
          return acc;
        }
        // Non-superuser: hide admin group
        if (!isSuperUser && item.id === 'admin') {
          return acc;
        }
      }

      // Check item permission
      if (item.permissions && !this.permissionService.hasAnyPermission(item.permissions)) {
        return acc;
      }

      // Process children
      const newItem = { ...item };
      if (newItem.children) {
        newItem.children = this.filterNavigation(newItem.children);
        // The platform admin manages the catalog, but never installs or operates tenant apps.
        if (isSuperUser && newItem.id === 'apps-platform') {
          newItem.children = newItem.children.filter((child) => child.id === 'apps-admin-catalog');
        }
        if (
          newItem.children.length === 0 &&
          (newItem.type === 'group' || newItem.type === 'collapse') &&
          newItem.id !== 'apps-installed'
        ) {
          return acc;
        }
      }

      acc.push(newItem);
      return acc;
    }, [] as NavigationItem[]);
  }
}
