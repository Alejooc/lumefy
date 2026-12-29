import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterModule } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import Swal from 'src/app/theme/shared/services/panel-alert';

interface FulfillmentTask {
  id: string; sale_id: string; status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  warehouse_name: string; created_at: string | null;
  sale: { id: string; client_name: string; item_count: number };
}

@Component({
  selector: 'app-picking-list', standalone: true,
  imports: [CommonModule, RouterModule, PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent],
  templateUrl: './picking-list.component.html'
})
export class PickingListComponent implements OnInit, OnDestroy {
  private api = inject(ApiService);
  tasks: FulfillmentTask[] = [];
  query = '';
  page = 0;
  readonly pageSize = 50;
  hasNext = false;
  loading = false;
  busy = false;
  error = '';
  private request = 0;
  private timer?: ReturnType<typeof setTimeout>;

  ngOnInit(): void { this.loadTasks(); }
  ngOnDestroy(): void { clearTimeout(this.timer); this.request++; }

  search(value: string): void {
    this.query = value;
    this.page = 0;
    this.request++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.loadTasks(), 300);
  }

  changePage(page: number): void {
    if (this.loading || page < 0 || (page > this.page && !this.hasNext)) return;
    this.page = page;
    this.loadTasks();
  }

  loadTasks(): void {
    clearTimeout(this.timer);
    const request = ++this.request;
    this.loading = true;
    this.error = '';
    this.api.get<FulfillmentTask[]>('/logistics/fulfillment-tasks', {
      active: true, search: this.query.trim(), skip: this.page * this.pageSize, limit: this.pageSize + 1
    }, true).subscribe({
      next: tasks => {
        if (request !== this.request) return;
        if (!tasks.length && this.page > 0) { this.page--; this.loadTasks(); return; }
        this.hasNext = tasks.length > this.pageSize;
        this.tasks = tasks.slice(0, this.pageSize);
        this.loading = false;
      },
      error: () => {
        if (request !== this.request) return;
        this.tasks = []; this.hasNext = false; this.loading = false;
        this.error = 'No se pudo cargar la preparación. Inténtalo de nuevo.';
      }
    });
  }

  async updateTask(task: FulfillmentTask, action: 'start' | 'complete'): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    const start = action === 'start';
    const result = await Swal.fire({
      title: start ? '¿Iniciar picking?' : '¿Finalizar picking?',
      text: start ? 'La orden pasará a preparación.' : 'La orden pasará a empaque si todas las unidades están registradas.',
      icon: 'question', showCancelButton: true,
      confirmButtonText: start ? 'Sí, iniciar' : 'Sí, finalizar', cancelButtonText: 'Cancelar'
    });
    if (!result.isConfirmed) { this.busy = false; return; }
    this.api.post('/logistics/fulfillment-tasks/' + task.id + '/' + action, {}, undefined, true).subscribe({
      next: () => {
        this.busy = false;
        Swal.fire(start ? 'Picking iniciado' : 'Picking finalizado',
          start ? 'Registra las unidades en el detalle de la orden.' : 'La orden pasó a empaque.', 'success');
        this.loadTasks();
      },
      error: (err: { error?: { detail?: string }; message?: string }) => {
        this.busy = false;
        Swal.fire('No se pudo actualizar', err.error?.detail || err.message || 'Intenta de nuevo.', 'error');
        this.loadTasks();
      }
    });
  }
}
