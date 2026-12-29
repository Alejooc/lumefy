import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, HostListener, Injector, OnInit, afterNextRender, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthService } from 'src/app/core/services/auth.service';
import {
  AppCatalogItem,
  AppInstallRequest,
  AppMarketplaceService,
  InstalledApp
} from 'src/app/core/services/app-marketplace.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';
import { environment } from 'src/environments/environment';

interface AppMarketMeta {
  eyebrow: string;
  tagline: string;
  accent: string;
  soft: string;
  icon: string;
  note: string;
}

@Component({
  selector: 'app-app-store',
  standalone: true,
  imports: [PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule],
  templateUrl: './app-store.component.html',
  styleUrl: './app-store.component.scss'
})
export class AppStoreComponent implements OnInit {
  issuedCredentials: InstalledApp | null = null;
  invitationCode = '';
  redeeming = false;
  redeemInvitation(): void {
    if (!this.invitationCode.trim() || this.redeeming) return;
    this.redeeming = true;
    this.appService.redeemInvitation(this.invitationCode.trim()).subscribe({
      next: () => {
        this.invitationCode = ''; this.redeeming = false;
        this.swal.success('Invitación aceptada'); this.reload();
      },
      error: () => {
        this.redeeming = false;
        this.swal.error('Invitación inválida', 'Comprueba el código o solicita una nueva invitación.');
      }
    });
  }
  private appService = inject(AppMarketplaceService);
  private permissionService = inject(PermissionService);
  private authService = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private swal = inject(SweetAlertService);

  private readonly curatedMeta: Record<string, AppMarketMeta> = {
    eleganthome: {
      eyebrow: 'Canal de venta',
      tagline: 'Conecta tu catálogo con el mundo mayorista.',
      accent: '#c9f146',
      soft: '#eff7d8',
      icon: 'package-export',
      note: 'Productos, inventario y órdenes en un solo flujo.'
    },
    ecommerce: {
      eyebrow: 'Canal digital',
      tagline: 'Lleva tu tienda online a una experiencia propia.',
      accent: '#ff7559',
      soft: '#fff0eb',
      icon: 'world-www',
      note: 'Diseña, publica y vende desde Lumefy.'
    },
    'google-analytics': {
      eyebrow: 'Analítica web',
      tagline: 'Entiende cada paso antes de la compra.',
      accent: '#f6a93b',
      soft: '#fff5df',
      icon: 'brand-google-analytics',
      note: 'Visitas, productos, carritos y conversiones en GA4.'
    },
    'google-tag-manager': {
      eyebrow: 'Gestión de etiquetas',
      tagline: 'Controla tus etiquetas desde un solo contenedor.',
      accent: '#4285f4',
      soft: '#eaf2ff',
      icon: 'brand-google',
      note: 'Eventos del storefront disponibles en dataLayer para GTM.'
    },
    'meta-pixel': {
      eyebrow: 'Publicidad social',
      tagline: 'Convierte el recorrido de compra en mejores campañas.',
      accent: '#4d78ff',
      soft: '#eaf0ff',
      icon: 'brand-meta',
      note: 'Eventos del storefront listos para Meta Ads.'
    },
    'tiktok-pixel': {
      eyebrow: 'Social commerce',
      tagline: 'Mide lo que inspira, conecta y convierte.',
      accent: '#17171b',
      soft: '#f1f1f3',
      icon: 'brand-tiktok',
      note: 'Señales de compra para TikTok Ads y audiencias.'
    },
    pos_module: {
      eyebrow: 'Operación en tienda',
      tagline: 'Una caja rápida para cada momento de venta.',
      accent: '#75cbd1',
      soft: '#e7f7f6',
      icon: 'device-desktop-analytics',
      note: 'Cobros, sesiones y existencias conectadas.'
    }
  };

  loading = false;
  loadError = '';
  catalog: AppCatalogItem[] = [];
  installedMap: Record<string, InstalledApp> = {};
  installingSlug: string | null = null;
  uninstallingSlug: string | null = null;
  private confirmingAction = false;
  private reloadRevision = 0;
  get actionBusy(): boolean { return this.confirmingAction || !!this.installingSlug || !!this.uninstallingSlug; }
  selectedApp: AppCatalogItem | null = null;
  private detailTrigger: HTMLElement | null = null;
  private readonly injector = inject(Injector);
  searchQuery = '';
  selectedCategory = 'Todas';
  viewMode: 'all' | 'installed' = 'all';
  browseOpen = false;

  get categories(): string[] {
    return Array.from(new Set(this.catalog.map((app) => app.category).filter((category): category is string => !!category)));
  }

  get filteredCatalog(): AppCatalogItem[] {
    const query = this.normalizeSearch(this.searchQuery);
    return this.catalog.filter((app) => {
      const matchesCategory = this.selectedCategory === 'Todas' || app.category === this.selectedCategory;
      const matchesView = this.viewMode === 'all' || this.hasInstallation(app.slug);
      const searchable = [app.name, app.description, app.category, ...(app.capabilities || [])]
        .filter(Boolean)
        .join(' ');
      return matchesCategory && matchesView && (!query || this.normalizeSearch(searchable).includes(query));
    });
  }

  get installationsOutsideCatalog(): InstalledApp[] {
    if (this.viewMode !== 'installed' || this.selectedCategory !== 'Todas') return [];
    const visible = new Set(this.catalog.map(app => app.slug));
    const query = this.normalizeSearch(this.searchQuery);
    return Object.values(this.installedMap).filter(install =>
      !visible.has(install.slug) && [install.name, install.slug].some(value => this.normalizeSearch(value).includes(query))
    );
  }

  private normalizeSearch(value: string): string {
    return value.trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  }

  get resultCount(): number {
    return this.filteredCatalog.length + this.installationsOutsideCatalog.length;
  }

  get featuredApp(): AppCatalogItem | null {
    return this.catalog.find((app) => app.slug === 'eleganthome') || this.catalog[0] || null;
  }

  get installedCount(): number {
    return Object.keys(this.installedMap).length;
  }

  ngOnInit(): void {
    if (this.authService.currentUserValue?.is_superuser) {
      this.router.navigate(['/apps/admin']);
      return;
    }
    if (!this.permissionService.hasPermission('manage_company')) {
      this.swal.error('Sin permiso', 'Solo administradores de empresa pueden instalar apps.');
      this.router.navigate(['/dashboard/default']);
      return;
    }
    if (this.route.snapshot.queryParamMap.get('unavailable') === 'pos_module') {
      this.swal.warning('POS no está disponible', 'Tu plan no tiene el módulo POS instalado o habilitado. Actívalo aquí para poder usarlo.');
    }
    this.reload();
  }

  reload(): void {
    const revision = ++this.reloadRevision;
    this.loading = true;
    this.loadError = '';
    this.appService.getCatalog(true).subscribe({
      next: (catalog) => {
        if (revision !== this.reloadRevision) return;
        this.catalog = catalog;
        this.appService.getInstalled(true).subscribe({
          next: (installed) => {
            if (revision !== this.reloadRevision) return;
            this.installedMap = installed.reduce((acc, item) => {
              acc[item.slug] = item;
              return acc;
            }, {} as Record<string, InstalledApp>);
            this.loading = false;
          },
          error: () => {
            if (revision !== this.reloadRevision) return;
            this.loading = false;
            this.loadError = 'No se pudo cargar el estado de las apps instaladas.';
          }
        });
      },
      error: () => {
        if (revision !== this.reloadRevision) return;
        this.loading = false;
        this.loadError = 'No se pudo cargar el catálogo de apps.';
      }
    });
  }

  isInstalled(slug: string): boolean {
    return !!this.installedMap[slug]?.is_enabled;
  }

  hasInstallation(slug: string): boolean {
    return !!this.installedMap[slug];
  }

  isPaused(slug: string): boolean {
    return this.hasInstallation(slug) && !this.isInstalled(slug);
  }
  hasVersionChange(app: AppCatalogItem): boolean {
    return this.isInstalled(app.slug) && this.installedMap[app.slug].installed_version !== app.version;
  }

  selectCategory(category: string): void {
    this.selectedCategory = category;
    this.browseOpen = false;
  }

  setViewMode(mode: 'all' | 'installed'): void {
    if (mode !== this.viewMode) this.selectedCategory = 'Todas';
    this.viewMode = mode;
  }

  categoryCount(category: string): number {
    return this.catalog.filter((app) => app.category === category).length;
  }

  openDeveloperCatalog(): void {
    this.router.navigate(['/apps/admin']);
  }

  openConnections(): void {
    const supplierId = this.route.snapshot.queryParamMap.get('default_supplier_id');
    this.router.navigate(['/integrations'], {
      queryParams: supplierId ? { default_supplier_id: supplierId } : undefined,
    });
  }

  openDevelopers(): void {
    this.router.navigate(['/apps/developers']);
  }

  assetUrl(url: string): string {
    return url.startsWith('/api/v1/') ? environment.apiUrl.replace(/\/api\/v1\/?$/, '') + url : url;
  }

  backToPanel(): void {
    this.router.navigate(['/dashboard/default']);
  }

  clearSearch(): void {
    this.searchQuery = '';
  }

  openDetails(app: AppCatalogItem, event?: Event): void {
    this.detailTrigger = (event?.target as HTMLElement | undefined)?.closest('.app-tile')?.querySelector('button') || document.activeElement as HTMLElement;
    this.selectedApp = app;
    this.browseOpen = false;
    afterNextRender(() => document.querySelector<HTMLElement>('.detail-close')?.focus(), { injector: this.injector });
  }

  closeDetails(): void {
    this.selectedApp = null;
    const trigger = this.detailTrigger;
    this.detailTrigger = null;
    afterNextRender(() => trigger?.focus(), { injector: this.injector });
  }

  @HostListener('document:keydown', ['$event'])
  onDetailKey(event: KeyboardEvent): void {
    if (this.issuedCredentials) {
      if (event.key === 'Escape') { event.preventDefault(); return; }
      if (event.key !== 'Tab') return;
      const controls = Array.from(document.querySelectorAll<HTMLElement>('#credential-dialog input, #credential-dialog button'));
      if (!controls.length) return;
      if (event.shiftKey && (document.activeElement === controls[0] || !controls.includes(document.activeElement as HTMLElement))) {
        event.preventDefault(); controls.at(-1)?.focus();
      } else if (!event.shiftKey && document.activeElement === controls.at(-1)) {
        event.preventDefault(); controls[0].focus();
      }
      return;
    }
    if (!this.selectedApp || document.querySelector('.swal2-container')) return;
    if (event.key === 'Escape') { event.preventDefault(); this.closeDetails(); return; }
    if (event.key !== 'Tab') return;
    const elements = Array.from(document.querySelectorAll<HTMLElement>('.detail-drawer button:not([disabled]), .detail-drawer a[href], .detail-drawer input:not([disabled])'));
    if (!elements.length) return;
    if (event.shiftKey && document.activeElement === elements[0]) { event.preventDefault(); elements.at(-1)?.focus(); }
    else if (!event.shiftKey && document.activeElement === elements.at(-1)) { event.preventDefault(); elements[0].focus(); }
  }

  openInstalled(slug: string): void {
    this.router.navigateByUrl(this.setupDestination(slug));
  }

  private setupDestination(slug: string): string {
    const supplierId = this.route.snapshot.queryParamMap.get('default_supplier_id');
    const app = this.catalog.find((item) => item.slug === slug);
    if (app?.connector_provider_key) {
      return `/apps/installed/${encodeURIComponent(slug)}/connections` +
        (supplierId ? `?default_supplier_id=${encodeURIComponent(supplierId)}` : '');
    }
    return app?.setup_url || this.installedMap[slug]?.setup_url || `/apps/installed/${encodeURIComponent(slug)}`;
  }

  async install(slug: string): Promise<void> {
    if (this.confirmingAction || this.installingSlug || this.uninstallingSlug) return;
    const app = this.catalog.find((item) => item.slug === slug);
    if (!app) return;

    const requestedScopes = app.requested_scopes || [];
    const scopeText = requestedScopes.length > 0 ? requestedScopes.map(scope => this.scopeLabel(scope)).join(', ') : 'Sin permisos especiales';
    this.confirmingAction = true;
    const confirmResult = await this.swal.confirm(
      `${this.hasVersionChange(app) ? 'Cambiar versión de' : 'Instalar'} ${app.name}`,
      `${this.pricingLabel(app)}. La app solicita estos permisos: ${scopeText}`
    );

    this.confirmingAction = false;
    if (!confirmResult?.isConfirmed) return;

    const payload: AppInstallRequest = {
      granted_scopes: requestedScopes,
      target_version: app.version
    };
    this.installAndWait(slug, payload);
  }

  installAndWait(slug: string, payload: AppInstallRequest): void {
    if (this.installingSlug) return;
    this.installingSlug = slug;
    this.appService.install(slug, payload, true).subscribe({
      next: (result) => {
        this.installingSlug = null;
        this.appService.notifyInstalledChanged();
        this.reload();
        if (result.new_api_key || result.new_client_secret || result.new_webhook_secret) {
          this.issuedCredentials = result;
          afterNextRender(() => document.querySelector<HTMLElement>('#credential-dialog input, #credential-dialog button')?.focus(),
            { injector: this.injector });
          return;
        }
        this.swal.success('Instalación completa');
        this.router.navigateByUrl(this.setupDestination(slug));
      },
      error: (err) => {
        this.installingSlug = null;
        this.swal.error('Error de instalación', err?.error?.detail || 'No se pudo instalar la app.');
      }
    });
  }

  finishCredentialSetup(): void {
    const slug = this.issuedCredentials?.slug;
    this.issuedCredentials = null;
    if (slug) this.router.navigateByUrl(this.setupDestination(slug));
  }

  async uninstall(slug: string): Promise<void> {
    if (this.confirmingAction || this.installingSlug || this.uninstallingSlug) return;
    this.confirmingAction = true;
    const result = await this.swal.confirm('¿Desactivar la app?', this.catalog.some(app => app.slug === slug)
      ? 'Se detendrán sus accesos para esta empresa. Podrás reactivarla desde Instaladas.'
      : 'Se detendrán sus accesos para esta empresa. Mientras esté fuera del catálogo no podrás reactivarla.');
    this.confirmingAction = false;
    if (!result.isConfirmed) return;
    this.uninstallingSlug = slug;
    this.appService.uninstall(slug, true).subscribe({
      next: () => {
        this.uninstallingSlug = null;
        this.closeDetails();
        this.appService.notifyInstalledChanged();
        this.swal.success('App desactivada');
        this.reload();
      },
      error: (err) => {
        this.uninstallingSlug = null;
        this.swal.error('Error', err?.error?.detail || 'No se pudo desactivar la app.');
      }
    });
  }

  scopeLabel(scope: string): string {
    const labels: Record<string, string> = {
      'products:read': 'Consultar productos del catálogo',
      'sales:create': 'Crear ventas',
      'inventory:read': 'Consultar inventario'
    };
    return labels[scope] ? `${labels[scope]} (${scope})` : scope;
  }

  pricingLabel(app: AppCatalogItem): string {
    if (app.pricing_model === 'included') return 'Incluida en tu plan';
    if (app.monthly_price <= 0) return 'Gratis';
    return `$${app.monthly_price}/mes`;
  }

  metaFor(app: AppCatalogItem): AppMarketMeta {
    return this.curatedMeta[app.slug] || {
      eyebrow: app.category || 'Aplicación',
      tagline: app.description || 'Amplía las capacidades de tu operación.',
      accent: '#9276e8',
      soft: '#f0ecff',
      icon: app.icon || 'apps',
      note: 'Una herramienta lista para trabajar contigo.'
    };
  }

  iconClass(app: AppCatalogItem): string {
    const icon = this.metaFor(app).icon.replace(/^ti-/, '');
    return `ti ti-${icon}`;
  }
}
