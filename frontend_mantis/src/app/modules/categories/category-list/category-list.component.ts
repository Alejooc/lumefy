import { Component, DestroyRef, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { Category, CategoryService } from '../category.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { PermissionService } from '../../../core/services/permission.service';
import { PanelServerList } from '../../../theme/shared/components/panel-server-list';

@Component({
    selector: 'app-category-list',
    standalone: false,
    templateUrl: './category-list.component.html',
    styleUrls: ['./category-list.component.scss']
})
export class CategoryListComponent implements OnInit {
    private categoryService = inject(CategoryService);
    private cdr = inject(ChangeDetectorRef);
    private swal = inject(SweetAlertService);
    private permissions = inject(PermissionService);
    readonly list = new PanelServerList<Category>(() => this.loadCategories(), inject(DestroyRef));
    private request = 0;
    isLoading = false;
    loadError = '';
    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }
    ngOnInit(): void { this.loadCategories(); }
    loadCategories(): void {
        const request = ++this.request, revision = this.list.revision;
        this.isLoading = true;
        this.loadError = '';
        this.categoryService.getCategories(this.list.query.trim(), this.list.page * this.list.pageSize, this.list.pageSize + 1).subscribe({
            next: data => {
                if (request !== this.request || revision !== this.list.revision) return;
                this.list.setRows(data);
                this.isLoading = false;
                this.cdr.markForCheck();
            },
            error: () => {
                if (request !== this.request || revision !== this.list.revision) return;
                this.loadError = 'No se pudieron cargar las categorías.';
                this.isLoading = false;
                this.cdr.markForCheck();
            }
        });
    }
    deleteCategory(category: Category): void {
        if (!this.canManageInventory || this.isLoading) return;
        this.swal.confirmDelete('la categoría «' + category.name + '»').then(confirmed => {
            if (!confirmed) return;
            this.isLoading = true;
            this.categoryService.deleteCategory(category.id).subscribe({
                next: () => { this.swal.success('Eliminada', 'Categoría eliminada.'); this.loadCategories(); },
                error: err => {
                    this.isLoading = false;
                    this.swal.error('No se pudo eliminar', typeof err.error?.detail === 'string' ? err.error.detail : 'Inténtalo de nuevo.');
                    this.cdr.markForCheck();
                }
            });
        });
    }
}
