import { Component, DestroyRef, OnInit, inject, ChangeDetectorRef } from '@angular/core';

import { FormsModule } from '@angular/forms';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { ApiService } from '../../core/services/api.service';
import { PermissionService } from '../../core/services/permission.service';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelPaginationComponent } from '../../theme/shared/components/panel-pagination.component';
import { PanelServerList } from '../../theme/shared/components/panel-server-list';

export interface UnitOfMeasure {
    id?: string;
    name: string;
    abbreviation?: string;
}

@Component({
    selector: 'app-uom-list',
    standalone: true,
    imports: [FormsModule, PanelHeaderComponent, PanelTableDirective, PanelActionDirective, PanelPaginationComponent],
    template: `
    <app-panel-header heading="Unidades de medida">
      @if (canManageInventory && !formOpen) { <button type="button" appPanelAction="primary" (click)="openForm()">Nueva unidad</button> }
    </app-panel-header>
    <div class="row">
      <div class="col-sm-12">
        <div class="card">
          <div class="card-body">
            @if (canManageInventory && formOpen) {
            <form class="row g-3 align-items-end mb-4" (ngSubmit)="saveUom()">
              <div class="col-md-4">
                <label class="form-label" for="uom-name">Nombre de unidad</label>
                <input id="uom-name" name="name" class="form-control" [(ngModel)]="newUom.name" required>
              </div>
              <div class="col-md-5">
                <label class="form-label" for="uom-abbreviation">Abreviación</label>
                <input id="uom-abbreviation" name="abbreviation" class="form-control" [(ngModel)]="newUom.abbreviation" placeholder="Abreviación (ej. kg)" maxlength="10">
              </div>
              <div class="col-md-3 d-flex flex-wrap gap-2">
                <button type="submit" appPanelAction="primary" [disabled]="!newUom.name.trim() || saving">{{ editingId ? 'Actualizar' : 'Crear' }}</button>
                <button type="button" appPanelAction="secondary" [disabled]="saving" (click)="closeForm()">Cancelar</button>
              </div>
            </form>
            }
            <!-- Loading -->
                @if (loading) {
                  <div class="text-center py-3">
                    <div class="spinner-border spinner-border-sm text-primary"></div>
                  </div>
                }
    
                @if (loadError) {
                  <div class="alert alert-danger d-flex justify-content-between align-items-center" role="alert">
                    <span>{{ loadError }}</span>
                    <button class="btn btn-outline-danger btn-sm" (click)="loadUnits()">Reintentar</button>
                  </div>
                }

                <!-- Table -->
                @if (!loading && !loadError) {
                  <div class="panel-toolbar">
                    <div class="panel-search">
                      <label class="form-label" for="uom-search">Buscar unidad</label>
                      <input id="uom-search" class="form-control" type="search" placeholder="Nombre o abreviación"
                        [ngModel]="list.query" (ngModelChange)="list.search($event)" maxlength="120">
                    </div>
                  </div>
                  <div class="table-responsive" tabindex="0" role="region" aria-label="Tabla de unidades de medida">
                    <table appPanelTable class="table table-hover panel-stacked-table">
                      <thead>
                        <tr>
                          <th>Nombre</th>
                          <th>Abreviación</th>
                          @if (canManageInventory) { <th>Acciones</th> }
                        </tr>
                      </thead>
                      <tbody>
                        @for (uom of list.rows; track uom.id) {
                          <tr>
                            <td data-label="Nombre" class="fw-bold">{{ uom.name }}</td>
                            <td data-label="Abreviación"><span class="badge bg-light text-dark">{{ uom.abbreviation || '—' }}</span></td>
                            @if (canManageInventory) { <td data-label="Acciones">
                              <div class="panel-actions">
                              <button class="btn" appPanelAction="secondary" [disabled]="formOpen || saving" (click)="editUom(uom)" [attr.aria-label]="'Editar unidad ' + uom.name">
                                <i class="ti ti-edit" aria-hidden="true"></i> Editar
                              </button>
                              <button class="btn" appPanelAction="danger" [disabled]="formOpen || saving" (click)="deleteUom(uom)" [attr.aria-label]="'Eliminar unidad ' + uom.name">
                                <i class="ti ti-trash" aria-hidden="true"></i> Eliminar
                              </button>
                              </div>
                            </td> }
                          </tr>
                        }
                        @if (list.rows.length === 0) {
                          <tr>
                            <td [attr.colspan]="canManageInventory ? 3 : 2" class="text-center text-muted py-3">{{ list.query ? 'Sin coincidencias.' : 'No hay unidades registradas.' }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                  @if (list.hasNext || list.page > 0) {
                    <app-panel-pagination [page]="list.page" [count]="list.rows.length" [busy]="loading" [hasNext]="list.hasNext"
                      noun="unidades" singularNoun="unidad" (previous)="list.previous()" (nextPage)="list.next()" />
                  }
                }
              </div>
            </div>
          </div>
        </div>
    `
})
export class UomListComponent implements OnInit {
    units: UnitOfMeasure[] = [];
    readonly list = new PanelServerList<UnitOfMeasure>(() => this.loadUnits(), inject(DestroyRef));
    formOpen = false;
    saving = false;
    private request = 0;
    newUom: UnitOfMeasure = { name: '', abbreviation: '' };
    editingId: string | null = null;
    loading = false;
    loadError = '';

    private api = inject(ApiService);
    private permissions = inject(PermissionService);
    get canManageInventory() { return this.permissions.hasPermission('manage_inventory'); }
    private cdr = inject(ChangeDetectorRef);

    ngOnInit() {
        this.loadUnits();
    }

    loadUnits() {
        const request = ++this.request;
        const revision = this.list.revision;
        this.loading = true;
        this.loadError = '';
        this.api.get<UnitOfMeasure[]>('/units-of-measure', { search: this.list.query.trim(), skip: this.list.page * this.list.pageSize, limit: this.list.pageSize + 1 }, true).subscribe({
            next: data => {
                if (request !== this.request || revision !== this.list.revision) return;
                this.units = data;
                this.list.setRows(data);
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (request !== this.request || revision !== this.list.revision) return;
                this.loading = false;
                this.loadError = 'No se pudieron cargar las unidades.';
                this.cdr.detectChanges();
            }
        });
    }

    openForm(): void {
        this.formOpen = true;
        setTimeout(() => document.getElementById('uom-name')?.focus());
    }

    closeForm(): void {
        if (!this.newUom.name.trim() || this.newUom.abbreviation?.trim()) { this.cancelEdit(); return; }
        void Swal.fire({ title: '¿Descartar cambios?', text: 'Se perderán los cambios sin guardar.', icon: 'warning',
            showCancelButton: true, confirmButtonText: 'Descartar', cancelButtonText: 'Seguir editando' })
            .then(result => { if (result.isConfirmed) this.cancelEdit(); });
    }

    saveUom(): void {
        const name = this.newUom.name.trim();
        if (!this.canManageInventory || !name || this.saving) return;
        const payload = { ...this.newUom, name, abbreviation: this.newUom.abbreviation?.trim() || '' };
        this.saving = true;
        const request = this.editingId
            ? this.api.put('/units-of-measure/' + this.editingId, payload, true)
            : this.api.post('/units-of-measure', payload, undefined, true);
        request.subscribe({
            next: () => {
                this.saving = false;
                this.cancelEdit();
                this.list.query = name;
                this.list.page = 0;
                this.list.revision++;
                this.loadUnits();
                void Swal.fire('Éxito', 'Unidad guardada correctamente', 'success');
            },
            error: (err: { error?: { detail?: string } }) => {
                this.saving = false;
                void Swal.fire('Error', err.error?.detail || 'No se pudo guardar', 'error');
                this.cdr.detectChanges();
            }
        });
    }

    editUom(item: UnitOfMeasure): void {
        if (!this.canManageInventory || this.saving) return;
        this.editingId = item.id!;
        this.newUom = { name: item.name, abbreviation: item.abbreviation || '' };
        this.openForm();
    }

    cancelEdit(): void {
        this.editingId = null;
        this.formOpen = false;
        this.newUom = { name: '', abbreviation: '' };
    }

    deleteUom(uom: UnitOfMeasure) {
        if (!this.canManageInventory || this.formOpen || this.saving) return;
        Swal.fire({
            title: '¿Eliminar unidad?',
            text: `Se eliminará "${uom.name}". Esta acción no se puede deshacer.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, eliminar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.api.delete(`/units-of-measure/${uom.id}`).subscribe({
                    next: () => {
                        Swal.fire('Eliminada', 'Unidad eliminada correctamente', 'success');
                        this.loadUnits();
                    },
                    error: (err: { error?: { detail?: string } }) => {
                        Swal.fire('Error', err.error?.detail || 'No se pudo eliminar', 'error');
                    }
                });
            }
        });
    }
}

