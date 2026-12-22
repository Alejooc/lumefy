import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { ClientListParams, ClientService } from '../client.service';
import { Client } from '../client.model';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { ExportService } from '../../../core/services/export.service';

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

  clients: Client[] = [];
  isLoading = false;
  loadError = '';
  private requestId = 0;
  searchQuery = '';
  selectedStatus = '';
  pageSkip = 0;
  readonly pageSize = 100;
  canLoadMore = false;

  ngOnInit(): void {
    this.loadClients();
  }

  loadClients(resetPage = true) {
    if (resetPage) this.pageSkip = 0;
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
    params.skip = this.pageSkip;
    params.limit = this.pageSize;

    this.clientService.getClients(params).subscribe({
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
    this.exportService.download('/clients/export', format);
  }
}
