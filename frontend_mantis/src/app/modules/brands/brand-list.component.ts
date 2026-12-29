import { Component, DestroyRef, OnInit, inject, ChangeDetectorRef } from '@angular/core';

import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { ApiService } from '../../core/services/api.service';
import { PermissionService } from '../../core/services/permission.service';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelPaginationComponent } from '../../theme/shared/components/panel-pagination.component';
import { PanelServerList } from '../../theme/shared/components/panel-server-list';

export interface Brand {
    id?: string;
    name: string;
    description?: string;
}

@Component({
    selector: 'app-brand-list',
    standalone: true,
    imports: [FormsModule, RouterModule, PanelHeaderComponent, PanelTableDirective, PanelActionDirective, PanelPaginationComponent],
    template: `
    <app-panel-header heading="Marcas">
      @if (canManageInventory && !formOpen) { <button type="button" appPanelAction="primary" (click)="openForm()">Nueva marca</button> }
    </app-panel-header>
    <div class="row">
      <div class="col-sm-12">
        <div class="card">
          <div class="card-body">
            @if (canManageInventory && formOpen) {
            <form class="row g-3 align-items-end mb-4" (ngSubmit)="saveBrand()">
              <div class="col-md-4">
                <label class="form-label" for="brand-name">Nombre de marca</label>
                <input id="brand-name" name="name" class="form-control" [(ngModel)]="newBrand.name" required>
              </div>
              <div class="col-md-5">
                <label class="form-label" for="brand-description">Descripción</label>
                <input id="brand-description" name="description" class="form-control" [(ngModel)]="newBrand.description" placeholder="Descripción (opcional)" >
              </div>
              <div class="col-md-3 d-flex flex-wrap gap-2">
                <button type="submit" appPanelAction="primary" [disabled]="!newBrand.name.trim() || saving">{{ editingId ? 'Actualizar' : 'Crear' }}</button>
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
                    <button class="btn btn-outline-danger btn-sm" (click)="loadBrands()">Reintentar</button>
                  </div>
                }

                <!-- Table -->
                @if (!loading && !loadError) {
                  <div class="panel-toolbar">
                    <div class="panel-search">
                      <label class="form-label" for="brand-search">Buscar marca</label>
                      <input id="brand-search" class="form-control" type="search" placeholder="Nombre o descripción"
                        [ngModel]="list.query" (ngModelChange)="list.search($event)" maxlength="120">
                    </div>
                  </div>
                  <div class="table-responsive" tabindex="0" role="region" aria-label="Tabla de marcas">
                    <table appPanelTable class="table table-hover panel-stacked-table">
                      <thead>
                        <tr>
                          <th>Nombre</th>
                          <th>Descripción</th>
                          <th style="width: 190px;">Acciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (brand of list.rows; track brand.id) {
                          <tr>
                            <td data-label="Nombre" class="fw-bold">{{ brand.name }}</td>
                            <td data-label="Descripción" class="text-muted">{{ brand.description || '—' }}</td>
                            <td data-label="Acciones">
                              <div class="panel-actions">
                              @if (canManageInventory) {
                              <button class="btn" appPanelAction="secondary" [disabled]="formOpen || saving" (click)="editBrand(brand)" [attr.aria-label]="'Editar marca ' + brand.name">
                                <i class="ti ti-edit" aria-hidden="true"></i> Editar
                              </button>
                              <button class="btn" appPanelAction="danger" [disabled]="formOpen || saving" (click)="deleteBrand(brand)" [attr.aria-label]="'Eliminar marca ' + brand.name">
                                <i class="ti ti-trash" aria-hidden="true"></i> Eliminar
                              </button>
                              }
                              <a class="btn" appPanelAction="secondary" [routerLink]="['/products']" [queryParams]="{brand_id: brand.id, brand_name: brand.name}" [attr.aria-label]="'Ver productos de ' + brand.name" title="Ver productos de la marca">
                                <i class="ti ti-package" aria-hidden="true"></i> Productos
                              </a>
                              </div>
                            </td>
                          </tr>
                        }
                        @if (list.rows.length === 0) {
                          <tr>
                            <td colspan="3" class="text-center text-muted py-3">{{ list.query ? 'Sin coincidencias.' : 'No hay marcas registradas.' }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                  @if (list.hasNext || list.page > 0) {
                    <app-panel-pagination [page]="list.page" [count]="list.rows.length" [busy]="loading" [hasNext]="list.hasNext"
                      noun="marcas" singularNoun="marca" (previous)="list.previous()" (nextPage)="list.next()" />
                  }
                }
              </div>
            </div>
          </div>
        </div>
    `
})
export class BrandListComponent implements OnInit {
    brands: Brand[] = [];
    readonly list = new PanelServerList<Brand>(() => this.loadBrands(), inject(DestroyRef));
    formOpen = false;
    saving = false;
    private request = 0;
    newBrand: Brand = { name: '', description: '' };
    editingId: string | null = null;
    loading = false;
    loadError = '';

    private api = inject(ApiService);
    private permissions = inject(PermissionService);
    get canManageInventory() { return this.permissions.hasPermission('manage_inventory'); }
    private cdr = inject(ChangeDetectorRef);

    ngOnInit() {
        this.loadBrands();
    }

    loadBrands() {
        const request = ++this.request;
        const revision = this.list.revision;
        this.loading = true;
        this.loadError = '';
        this.api.get<Brand[]>('/brands', { search: this.list.query.trim(), skip: this.list.page * this.list.pageSize, limit: this.list.pageSize + 1 }, true).subscribe({
            next: data => {
                if (request !== this.request || revision !== this.list.revision) return;
                this.brands = data;
                this.list.setRows(data);
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (request !== this.request || revision !== this.list.revision) return;
                this.loading = false;
                this.loadError = 'No se pudieron cargar las marcas.';
                this.cdr.detectChanges();
            }
        });
    }

    openForm(): void {
        this.formOpen = true;
        setTimeout(() => document.getElementById('brand-name')?.focus());
    }

    closeForm(): void {
        if (!this.newBrand.name.trim() || this.newBrand.description?.trim()) { this.cancelEdit(); return; }
        void Swal.fire({ title: '¿Descartar cambios?', text: 'Se perderán los cambios sin guardar.', icon: 'warning',
            showCancelButton: true, confirmButtonText: 'Descartar', cancelButtonText: 'Seguir editando' })
            .then(result => { if (result.isConfirmed) this.cancelEdit(); });
    }

    saveBrand(): void {
        const name = this.newBrand.name.trim();
        if (!this.canManageInventory || !name || this.saving) return;
        const payload = { ...this.newBrand, name, description: this.newBrand.description?.trim() || '' };
        this.saving = true;
        const request = this.editingId
            ? this.api.put('/brands/' + this.editingId, payload, true)
            : this.api.post('/brands', payload, undefined, true);
        request.subscribe({
            next: () => {
                this.saving = false;
                this.cancelEdit();
                this.list.query = name;
                this.list.page = 0;
                this.list.revision++;
                this.loadBrands();
                void Swal.fire('Éxito', 'Marca guardada correctamente', 'success');
            },
            error: (err: { error?: { detail?: string } }) => {
                this.saving = false;
                void Swal.fire('Error', err.error?.detail || 'No se pudo guardar', 'error');
                this.cdr.detectChanges();
            }
        });
    }

    editBrand(item: Brand): void {
        if (!this.canManageInventory || this.saving) return;
        this.editingId = item.id!;
        this.newBrand = { name: item.name, description: item.description || '' };
        this.openForm();
    }

    cancelEdit(): void {
        this.editingId = null;
        this.formOpen = false;
        this.newBrand = { name: '', description: '' };
    }

    deleteBrand(brand: Brand) {
        if (!this.canManageInventory || this.formOpen || this.saving) return;
        Swal.fire({
            title: '¿Eliminar marca?',
            text: `Se eliminará "${brand.name}". Esta acción no se puede deshacer.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, eliminar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.api.delete(`/brands/${brand.id}`).subscribe({
                    next: () => {
                        Swal.fire('Eliminada', 'Marca eliminada correctamente', 'success');
                        this.loadBrands();
                    },
                    error: (err: { error?: { detail?: string } }) => {
                        Swal.fire('Error', err.error?.detail || 'No se pudo eliminar', 'error');
                    }
                });
            }
        });
    }
}

