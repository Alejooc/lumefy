import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { ClientListParams, ClientService } from '../client.service';
import { Client } from '../client.model';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { ExportService } from '../../../core/services/export.service';
import { AuthService } from '../../../core/services/auth.service';
import { ActivatedRoute, Router } from '@angular/router';

@Component({
  selector: 'app-client-list',
  templateUrl: './client-list.html',
  styleUrls: ['./client-list.scss'],
  standalone: false
})
export class ClientListComponent implements OnInit {
  private clientService = inject(ClientService);
  private swal = inject(SweetAlertService);
  private cdr = inject(ChangeDetectorRef);
  private exportService = inject(ExportService);
  private auth = inject(AuthService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  clients: Client[] = [];
  isLoading = false;
  loadError = '';
  private requestId = 0;
  private appliedFilters: Record<string, string> = {};
  searchQuery = '';
  selectedStatus = '';
  pageSkip = 0;
  readonly pageSize = 100;
  canLoadMore = false;
  readonly canManageClients = !!(this.auth.currentUserValue?.role?.permissions?.['manage_clients'] ||
    this.auth.currentUserValue?.role?.permissions?.['all']);
  copiedEmail = '';

  get listQueryParams(): Record<string, string | number | null> {
    return { q: this.searchQuery.trim() || null, status: this.selectedStatus || null, skip: this.pageSkip || null };
  }

  ngOnInit(): void {
    const query = this.route.snapshot.queryParamMap;
    this.searchQuery = query.get('q') || '';
    this.selectedStatus = query.get('status') || '';
    const requestedSkip = Number(query.get('skip') || 0);
    this.pageSkip = Number.isFinite(requestedSkip) && requestedSkip >= 0
      ? Math.floor(requestedSkip / this.pageSize) * this.pageSize : 0;
    this.loadClients(false);
  }

  loadClients(resetPage = true) {
    if (resetPage) this.pageSkip = 0;
    this.syncUrl();
    const requestId = ++this.requestId;
    this.isLoading = true;
    this.loadError = '';
    const params: ClientListParams = {};
    if (this.searchQuery) {
      params.q = this.searchQuery;
    }
    if (this.selectedStatus) {
      params.status = this.selectedStatus;
    }
    this.appliedFilters = {};
    if (this.searchQuery.trim()) this.appliedFilters['q'] = this.searchQuery.trim();
    if (this.selectedStatus) this.appliedFilters['status'] = this.selectedStatus;
    params.skip = this.pageSkip;
    params.limit = this.pageSize;

    this.clientService.getClients(params, true).subscribe({
      next: (data) => {
        if (requestId !== this.requestId) return;
        this.clients = data;
        this.canLoadMore = data.length === this.pageSize;
        this.isLoading = false;
        this.cdr.detectChanges();
      },
      error: () => {
        if (requestId !== this.requestId) return;
        this.isLoading = false;
        this.loadError = 'No se pudieron cargar los clientes. Se conservaron los filtros.';
        this.cdr.detectChanges();
      }
    });
  }

  clearFilters(): void {
    this.searchQuery = '';
    this.selectedStatus = '';
    this.loadClients();
  }

  private syncUrl(): void {
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: this.listQueryParams,
      queryParamsHandling: 'merge',
      replaceUrl: true
    });
  }

  statusLabel(status: string): string {
    const labels: Record<string, string> = { active: 'Activo', inactive: 'Inactivo', prospective: 'Prospecto', at_risk: 'En riesgo' };
    return labels[status] || 'Sin estado';
  }

  async copyEmail(email: string): Promise<void> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(email);
      } else {
        const input = document.createElement('textarea');
        input.value = email;
        input.setAttribute('readonly', '');
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        const copied = document.execCommand('copy');
        input.remove();
        if (!copied) throw new Error('No se pudo copiar');
      }
      this.copiedEmail = email;
      setTimeout(() => { if (this.copiedEmail === email) this.copiedEmail = ''; }, 1800);
      this.cdr.detectChanges();
    } catch {
      this.swal.error('No se pudo copiar el correo. Selecciónalo y cópialo manualmente.');
    }
  }

  previousPage() {
    if (this.pageSkip === 0) return;
    this.pageSkip = Math.max(0, this.pageSkip - this.pageSize);
    this.loadClients(false);
  }

  nextPage() {
    if (!this.canLoadMore || this.isLoading) return;
    this.pageSkip += this.pageSize;
    this.loadClients(false);
  }

  deleteClient(id: string) {
    this.swal.confirm('¿Estás seguro?', 'No podrás revertir esto').then((result) => {
      if (result.isConfirmed) {
        this.clientService.deleteClient(id).subscribe({
          next: () => {
            this.swal.success('Cliente eliminado');
            this.loadClients();
          },
          error: () => this.swal.error('Error al eliminar')
        });
      }
    });
  }

  exportData(format: 'excel' | 'csv') {
    this.exportService.download('/clients/export', format, this.appliedFilters);
  }
}
