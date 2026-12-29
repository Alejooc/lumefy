import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';
import { Observable } from 'rxjs';
import { ApiService } from 'src/app/core/services/api.service';
import { AuthService } from 'src/app/core/services/auth.service';

interface Organization { id: string; name: string; role: string; }
interface Application { id: string; slug: string; definition_id?: string; }
interface Version {
  id: string; application_id: string; version: string; status: string;
  manifest: Record<string, unknown>; history: { status: string; reason: string; at: string }[];
  app_slug?: string; publisher?: string; changes?: Record<string, { before: unknown; after: unknown }>;
  active_companies?: number;
}

@Component({
  selector: 'app-developer-portal',
  standalone: true,
  imports: [PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule, RouterLink],
  templateUrl: './developer-portal.component.html',
  styles: [`
    .portal { max-width: 1050px; margin: auto; padding: 1rem; }
    .panel { border: 1px solid var(--bs-border-color); border-radius: 1rem; padding: 1.25rem; margin: 1rem 0; background: var(--bs-body-bg); }
    .fields { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(240px,100%),1fr)); gap: .85rem; }
    label { display: block; font-weight: 500; } .actions { display: flex; flex-wrap: wrap; gap: .5rem; margin-top: .75rem; }
    .record { border-top: 1px solid var(--bs-border-color); padding: .8rem 0; overflow-wrap: anywhere; }
  `]
})
export class DeveloperPortalComponent implements OnInit {
  private api = inject(ApiService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private destroyRef = inject(DestroyRef);
  private cdr = inject(ChangeDetectorRef);
  private swal = inject(SweetAlertService);
  readonly admin = !!this.auth.currentUserValue?.is_superuser;
  get reviewOnly() { return this.admin && this.route.snapshot.queryParamMap.get('section') === 'review'; }
  orgs: Organization[] = [];
  apps: Application[] = [];
  versions: Version[] = [];
  reviews: Version[] = [];
  orgId = ''; appId = ''; orgName = ''; slug = ''; email = ''; role = 'EDITOR';
  message = ''; error = ''; busy = false; reviewReasons: Record<string, string> = {};
  reviewView: 'pending' | 'history' = 'pending';
  get visibleReviews() {
    return this.reviews.filter(v => this.reviewView === 'pending'
      ? ['SUBMITTED', 'IN_REVIEW', 'APPROVED'].includes(v.status)
      : !['SUBMITTED', 'IN_REVIEW', 'APPROVED'].includes(v.status));
  }
  newScopes(v: Version): string[] {
    const change = v.changes?.['requested_scopes'];
    const before = Array.isArray(change?.before) ? change.before : [];
    const after = Array.isArray(change?.after) ? change.after : [];
    return after.filter((scope): scope is string => typeof scope === 'string' && !before.includes(scope));
  }
  version = '1.0.0';
  invitation = '';
  sandbox: { access_token: string; expires_in: number; catalog_path: string } | null = null;
  showSandboxToken = false;
  manifest = { name: '', description: '', category: 'Integraciones', distribution: 'public' as 'public' | 'private', support_url: '', privacy_url: '',
    docs_url: '', setup_url: '', events_url: '', icon_url: '', screenshots: [] as string[], test_evidence: '', pricing_model: 'free' as const,
    requested_scopes: [] as string[], capabilities: ['external_api'] };
  screenshotsText = '';
  editingId = '';
  draftOpen = false;
  draftChanged = false;
  get selectedOrg() { return this.orgs.find(org => org.id === this.orgId); }
  get selectedApp() { return this.apps.find(app => app.id === this.appId); }
  get canEdit() { return ['OWNER', 'EDITOR'].includes(this.selectedOrg?.role || ''); }
  get isOwner() { return this.orgs.find(org => org.id === this.orgId)?.role === 'OWNER'; }

  statusLabel(status: string): string {
    const labels: Record<string, string> = { DRAFT: 'Borrador', SUBMITTED: 'Enviada', IN_REVIEW: 'En revisión',
      CHANGES_REQUESTED: 'Cambios solicitados', APPROVED: 'Aprobada', PUBLISHED: 'Publicada',
      SUSPENDED: 'Suspendida', WITHDRAWN: 'Retirada', ROLLBACK: 'Versión restaurada' };
    return labels[status] || status;
  }

  ngOnInit() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
      if (!(this.admin && params.get('section') === 'review') && !this.orgs.length) this.loadOrgs();
    });
    if (this.admin) this.loadReview();
  }
  private call<T>(request: Observable<T>, done: (value: T) => void) {
    this.busy = true; this.error = ''; this.message = '';
    request.subscribe({ next: value => { this.busy = false; done(value); },
      error: err => { this.busy = false; this.error = typeof err?.error?.detail === 'string'
        ? err.error.detail : 'Revisa los campos y vuelve a intentarlo.'; } });
  }
  loadOrgs() { this.call(this.api.get<Organization[]>('/developer-marketplace/workspace'), v => { this.orgs = v; }); }
  createOrg() {
    this.call(this.api.post('/developer-marketplace/organizations', { name: this.orgName }), () => {
      this.orgName = ''; this.loadOrgs();
    });
  }
  selectOrg() {
    this.appId = ''; this.apps = []; this.versions = []; this.sandbox = null; this.invitation = '';
    this.email = ''; this.resetDraft();
    const org = this.orgId;
    if (org) this.call(this.api.get<Application[]>(`/developer-marketplace/organizations/${org}/apps`), v => {
      if (this.orgId === org) this.apps = v;
    });
  }
  invite() {
    this.call(this.api.post(`/developer-marketplace/organizations/${this.orgId}/members`, { email: this.email, role: this.role }),
      () => { this.email = ''; this.message = 'Colaborador agregado.'; });
  }
  createApp() {
    this.call(this.api.post<Application>(`/developer-marketplace/organizations/${this.orgId}/apps`, { slug: this.slug }), app => {
      this.apps.push(app); this.appId = app.id; this.slug = ''; this.selectApp();
    });
  }
  selectApp() {
    this.versions = []; this.sandbox = null; this.showSandboxToken = false; this.resetDraft();
    const app = this.appId;
    if (app) this.call(this.api.get<Version[]>(`/developer-marketplace/apps/${app}/versions`), v => {
      if (this.appId === app) this.versions = v;
    });
  }
  resetDraft() {
    this.draftOpen = false;
    this.draftChanged = false;
    this.editingId = ''; this.version = '1.0.0'; this.screenshotsText = '';
    this.manifest = { name: '', description: '', category: 'Integraciones', distribution: 'public', support_url: '', privacy_url: '',
      docs_url: '', setup_url: '', events_url: '', icon_url: '', screenshots: [], test_evidence: '', pricing_model: 'free', requested_scopes: [], capabilities: ['external_api'] };
  }
  edit(v: Version) {
    if (!this.canEdit || this.busy || this.draftOpen) return;
    this.draftOpen = true;
    this.editingId = v.id; this.version = v.version;
    this.manifest = {
      ...this.manifest, ...v.manifest,
      screenshots: Array.isArray(v.manifest['screenshots']) ? v.manifest['screenshots'] : [],
      requested_scopes: Array.isArray(v.manifest['requested_scopes']) ? v.manifest['requested_scopes'] : [],
      capabilities: Array.isArray(v.manifest['capabilities']) ? v.manifest['capabilities'] : ['external_api']
    } as typeof this.manifest;
    this.screenshotsText = this.manifest.screenshots.join('\n');
  }
  copyDraft(v: Version) {
    if (!this.canEdit || this.busy || this.draftOpen) return;
    this.edit(v);
    this.editingId = '';
    const parts = v.version.split('.').map(Number);
    this.version = [parts[0], parts[1], parts[2] + 1].join('.');
    this.message = 'Borrador preparado. Revisa el número de versión antes de guardar.';
  }
  newDraft() { if (this.canEdit && !this.busy && !this.draftOpen) { this.resetDraft(); this.draftOpen = true; } }
  async closeDraft(dirty: boolean) {
    if (dirty || this.draftChanged) {
      const result = await this.swal.confirm('¿Cerrar el borrador?', 'Se perderán los cambios sin guardar.');
      if (!result.isConfirmed) return;
    }
    this.resetDraft();
  }
  toggle(list: 'requested_scopes' | 'capabilities', value: string, checked: boolean) {
    this.draftChanged = true;
    this.manifest[list] = checked ? [...new Set([...this.manifest[list], value])] : this.manifest[list].filter(v => v !== value);
  }
  save() {
    if (!this.canEdit || this.busy || !this.appId) return;
    const manifest = { ...this.manifest, setup_url: this.manifest.setup_url || null, events_url: this.manifest.events_url || null,
      icon_url: this.manifest.icon_url || null,
      screenshots: this.screenshotsText.split('\n').map(s => s.trim()).filter(Boolean) };
    const body = { version: this.version, manifest };
    const base = `/developer-marketplace/apps/${this.appId}/versions`;
    const request = this.editingId ? this.api.put(`${base}/${this.editingId}`, body, true) : this.api.post(base, body, undefined, true);
    this.call(request, () => { this.selectApp(); this.message = 'Borrador guardado.'; });
  }
  submit(v: Version) {
    if (!this.canEdit || this.busy || this.draftOpen) return;
    this.call(this.api.post(`/developer-marketplace/apps/${this.appId}/versions/${v.id}/submit`), () => {
      this.selectApp(); this.message = 'Versión enviada a revisión.';
    });
  }

  openSandbox(v: Version) {
    this.sandbox = null; this.showSandboxToken = false;
    this.call(this.api.post<{ access_token: string; expires_in: number; catalog_path: string }>(
      `/developer-marketplace/apps/${this.appId}/versions/${v.id}/sandbox`), result => {
      this.sandbox = result;
      this.message = 'Acceso temporal al catálogo aislado generado.';
    });
  }

  canSandbox(v: Version): boolean {
    const capabilities = v.manifest['capabilities'];
    const scopes = v.manifest['requested_scopes'];
    return Array.isArray(capabilities) && capabilities.includes('external_api') &&
      Array.isArray(scopes) && scopes.includes('products:read');
  }
  createInvitation() {
    this.call(this.api.post<{ invitation: string }>(`/developer-marketplace/apps/${this.appId}/invitations`), result => {
      this.invitation = result.invitation;
      this.message = 'Invitación de un solo uso creada. Compártela de forma segura.';
    });
  }
  loadReview() { this.call(this.api.get<Version[]>('/developer-marketplace/review'), v => this.reviews = v); }
  async review(v: Version, action: string) {
    const reason = (this.reviewReasons[v.id] || '').trim();
    if (this.busy) return;
    if (reason.length < 3) { this.error = 'Escribe un motivo de al menos 3 caracteres para esta versión.'; return; }
    const confirmation = await this.swal.confirm('Confirmar decisión', `${v.app_slug} · ${v.version} · ${reason}`);
    if (!confirmation.isConfirmed || this.busy) return;
    this.call(this.api.post(`/developer-marketplace/review/${v.id}`, { action, reason }), () => {
      delete this.reviewReasons[v.id]; this.loadReview();
    });
  }
  downloadTemplate() {
    const data = { version: '1.0.0', manifest: { name: 'Mi aplicación', description: 'Descripción de la aplicación',
      category: 'Integraciones', requested_scopes: ['products:read'], capabilities: ['external_api'], pricing_model: 'free', test_evidence: '',
      support_url: 'https://example.com/support', privacy_url: 'https://example.com/privacy',
      docs_url: 'https://example.com/docs', setup_url: null, events_url: null, screenshots: [] } };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a'); link.href = url; link.download = 'lumefy-app-manifest.json'; link.click();
    URL.revokeObjectURL(url);
  }
  changeKeys(v: Version) { return Object.keys(v.changes || {}); }
  display(value: unknown) { return value == null ? '—' : typeof value === 'string' ? value : JSON.stringify(value); }
  uploadImage(event: Event, kind: 'icon' | 'screenshot') {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !this.orgId) return;
    const form = new FormData(); form.append('file', file);
    this.call(this.api.post<{ reference: string }>(`/developer-marketplace/organizations/${this.orgId}/assets`, form), result => {
      if (kind === 'icon') this.manifest.icon_url = result.reference;
      else this.screenshotsText = [this.screenshotsText, result.reference].filter(Boolean).join('\n');
      input.value = ''; this.message = 'Imagen guardada en el editor.';
    });
  }
  importTemplate(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || !this.canEdit || this.busy) return;
    this.error = ''; this.message = '';
    if (file.size > 65536) { this.error = 'El manifiesto supera 64 KB.'; return; }
    file.text().then(text => {
      const data = JSON.parse(text);
      if (!data.manifest || typeof data.manifest !== 'object' || Array.isArray(data.manifest) ||
        typeof data.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(data.version)) throw new Error();
      const imported = data.manifest;
      const strings = ['name','description','category','support_url','privacy_url','docs_url','setup_url','events_url','icon_url','test_evidence'] as const;
      const manifest = { ...this.manifest };
      for (const key of strings) {
        if (imported[key] != null && typeof imported[key] !== 'string') throw new Error();
        if (typeof imported[key] === 'string') manifest[key] = imported[key];
      }
      for (const key of ['screenshots','requested_scopes','capabilities'] as const) {
        if (imported[key] != null && (!Array.isArray(imported[key]) || !imported[key].every((v: unknown) => typeof v === 'string'))) throw new Error();
        if (Array.isArray(imported[key])) manifest[key] = imported[key];
      }
      if (imported.distribution != null && !['public','private'].includes(imported.distribution)) throw new Error();
      if (imported.distribution) manifest.distribution = imported.distribution;
      this.editingId = ''; this.version = data.version;
      this.draftOpen = true;
      this.draftChanged = true;
      this.manifest = manifest;
      this.screenshotsText = (this.manifest.screenshots || []).join('\n');
      this.message = 'Manifiesto cargado. Revisa los campos antes de guardar.';
      this.cdr.markForCheck();
    }).catch(() => { this.error = 'El archivo no contiene un manifiesto válido.'; this.cdr.markForCheck(); });
  }
}
