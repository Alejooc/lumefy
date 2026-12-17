import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { Category, CategoryService } from '../category.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { PermissionService } from '../../../core/services/permission.service';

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

    categories: Category[] = [];
    isLoading = false;
    loadError = '';

    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    ngOnInit(): void {
        this.loadCategories();
    }

    loadCategories() {
        this.isLoading = true;
        this.loadError = '';
        this.categoryService.getCategories().subscribe({
            next: (data) => {
                this.categories = data;
                this.isLoading = false;
                this.cdr.detectChanges(); // Force UI update
            },
            error: () => {
                this.loadError = 'No se pudieron cargar las categorías.';
                this.isLoading = false;
                this.cdr.detectChanges();
            }
        });
    }

    deleteCategory(id: string) {
        if (!this.canManageInventory) return;
        this.swal.confirmDelete().then((confirmed) => {
            if (confirmed) {
                this.isLoading = true;
                this.categoryService.deleteCategory(id).subscribe({
                    next: () => {
                        this.swal.success('Deleted!', 'Category has been deleted.');
                        this.loadCategories(); // Reload list
                    },
                    error: (err) => {
                        console.error('Error deleting category', err);
                        this.swal.error('Error', 'Could not delete category.');
                        this.isLoading = false;
                        this.cdr.detectChanges();
                    }
                });
            }
        });
    }
}
