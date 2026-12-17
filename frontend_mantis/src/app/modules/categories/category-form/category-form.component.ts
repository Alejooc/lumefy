import { Component, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { CategoryService } from '../category.service';
import { PermissionService } from '../../../core/services/permission.service';

@Component({
    selector: 'app-category-form',
    standalone: false,
    templateUrl: './category-form.component.html',
    styleUrls: ['./category-form.component.scss']
})
export class CategoryFormComponent implements OnInit {
    private fb = inject(FormBuilder);
    private categoryService = inject(CategoryService);
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private permissions = inject(PermissionService);

    form: FormGroup;
    isEditMode = false;
    categoryId: string | null = null;
    submitted = false;
    isLoading = false;
    loadError = '';
    recordLoaded = true;
    private loadRequestId = 0;

    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    constructor() {
        this.form = this.fb.group({
            name: ['', Validators.required],
            description: ['']
        });
    }

    ngOnInit(): void {
        this.categoryId = this.route.snapshot.paramMap.get('id');
        if (this.categoryId) {
            this.isEditMode = true;
            this.recordLoaded = false;
            this.loadCategory(this.categoryId);
        }
    }

    loadCategory(id: string) {
        const requestId = ++this.loadRequestId;
        this.isLoading = true;
        this.loadError = '';
        this.categoryService.getCategory(id).subscribe({
            next: (data) => {
                if (requestId !== this.loadRequestId || this.categoryId !== id) return;
                this.form.patchValue(data);
                this.recordLoaded = true;
                this.isLoading = false;
            },
            error: () => {
                if (requestId !== this.loadRequestId || this.categoryId !== id) return;
                this.recordLoaded = false;
                this.isLoading = false;
                this.loadError = 'No se pudieron cargar los datos guardados de la categoría.';
            }
        });
    }

    retryLoad(): void {
        if (this.categoryId) this.loadCategory(this.categoryId);
    }

    onSubmit() {
        if (!this.canManageInventory) return;
        if (this.isEditMode && (!this.recordLoaded || this.isLoading || !!this.loadError)) return;
        this.submitted = true;
        if (this.form.invalid) {
            return;
        }

        const categoryData = this.form.value;

        if (this.isEditMode && this.categoryId) {
            this.categoryService.updateCategory(this.categoryId, categoryData).subscribe({
                next: () => {
                    this.router.navigate(['/categories']);
                },
                error: (err) => console.error('Error updating category', err)
            });
        } else {
            this.categoryService.createCategory(categoryData).subscribe({
                next: () => {
                    this.router.navigate(['/categories']);
                },
                error: (err) => console.error('Error creating category', err)
            });
        }
    }

    onCancel() {
        this.router.navigate(['/categories']);
    }
}
