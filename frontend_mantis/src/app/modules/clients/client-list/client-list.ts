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

  ngOnInit(): void {
    this.loadClients();
  }

  loadClients() {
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

    this.clientService.getClients(params).subscribe({
      next: (data) => {
        if (requestId !== this.requestId) return;
        this.clients = data;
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
