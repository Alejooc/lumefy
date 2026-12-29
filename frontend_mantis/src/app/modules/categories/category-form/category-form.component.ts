import { ChangeDetectorRef, Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { finalize } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';
import { Category, CategoryService } from '../category.service';
import { PermissionService } from '../../../core/services/permission.service';

@Component({
    selector: 'app-category-form',
    standalone: false,
    templateUrl: './category-form.component.html',
    styleUrls: ['./category-form.component.scss']
})
export class CategoryFormComponent implements OnInit, OnDestroy {
    private fb = inject(FormBuilder);
    private categoryService = inject(CategoryService);
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private permissions = inject(PermissionService);
    private cdr = inject(ChangeDetectorRef);

    form: FormGroup;
    isEditMode = false;
    categoryId: string | null = null;
    submitted = false;
    saving = false;
    saveError = '';
    isLoading = false;
    loadError = '';
    recordLoaded = true;
    private loadRequestId = 0;
    parentOptions: Category[] = [];
    parentSearch = '';
    parentLabel = '';
    parentLoading = false;
    parentError = false;
    parentHasNext = false;
    parentPickerOpen = false;
    private parentPage = 0;
    private parentRequest = 0;
    private parentTimer: ReturnType<typeof setTimeout> | undefined;


    get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

    constructor() {
        this.form = this.fb.group({
            name: ['', Validators.required],
            description: [''],
            parent_id: [null as string | null]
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
                if (data.parent_id) {
                    this.categoryService.getCategory(data.parent_id).subscribe({
                        next: parent => { if (this.form.value.parent_id === parent.id) this.parentLabel = parent.name; this.cdr.markForCheck(); },
                        error: () => { this.parentLabel = 'Categoría superior seleccionada'; this.cdr.markForCheck(); }
                    });
                }
                this.recordLoaded = true;
                this.isLoading = false;
                this.cdr.markForCheck();
            },
            error: () => {
                if (requestId !== this.loadRequestId || this.categoryId !== id) return;
                this.recordLoaded = false;
                this.isLoading = false;
                this.loadError = 'No se pudieron cargar los datos guardados de la categoría.';
                this.cdr.markForCheck();
            }
        });
    }

    openParentPicker(): void {
        if (this.parentPickerOpen) return;
        this.parentPickerOpen = true;
        this.parentPage = 0;
        this.loadParents();
    }

    searchParents(value: string): void {
        this.parentSearch = value;
        this.parentPage = 0;
        this.parentRequest++;
        clearTimeout(this.parentTimer);
        this.parentTimer = setTimeout(() => this.loadParents(), 200);
    }

    loadParents(append = false): void {
        const request = ++this.parentRequest;
        this.parentLoading = true;
        this.parentError = false;
        this.categoryService.getCategories(this.parentSearch.trim(), this.parentPage * 10, 11).subscribe({
            next: rows => {
                if (request !== this.parentRequest) return;
                this.parentHasNext = rows.length > 10;
                const options = rows.slice(0, 10).filter(row => row.id !== this.categoryId);
                this.parentOptions = append ? [...this.parentOptions, ...options] : options;
                this.parentLoading = false;
                this.cdr.markForCheck();
            },
            error: () => {
                if (request !== this.parentRequest) return;
                this.parentLoading = false;
                this.parentError = true;
                this.cdr.markForCheck();
            }
        });
    }

    moreParents(): void {
        if (this.parentLoading || !this.parentHasNext) return;
        this.parentPage++;
        this.loadParents(true);
    }

    selectParent(parent: Category | null): void {
        this.form.controls['parent_id'].setValue(parent?.id || null);
        this.form.markAsDirty();
        this.parentLabel = parent?.name || '';
        this.parentOptions = [];
        this.parentSearch = '';
        this.parentPickerOpen = false;
        this.parentRequest++;
        this.parentLoading = false;
        clearTimeout(this.parentTimer);
    }

    ngOnDestroy(): void {
        clearTimeout(this.parentTimer);
        this.parentRequest++;
        this.loadRequestId++;
    }

    retryLoad(): void {
        if (this.categoryId) this.loadCategory(this.categoryId);
    }

    onSubmit() {
        if (!this.canManageInventory || this.saving) return;
        if (this.isEditMode && (!this.recordLoaded || this.isLoading || !!this.loadError)) return;
        this.submitted = true;
        if (this.form.invalid) {
            return;
        }

        const categoryData = { ...this.form.value, name: String(this.form.value.name || '').trim() };
        if (!categoryData.name) { this.saveError = 'El nombre es obligatorio.'; return; }

        this.saving = true;
        this.saveError = '';
        const request$ = this.isEditMode && this.categoryId
            ? this.categoryService.updateCategory(this.categoryId, categoryData)
            : this.categoryService.createCategory(categoryData);
        request$.pipe(finalize(() => { this.saving = false; })).subscribe({
            next: () => { this.saving = false; this.form.markAsPristine(); this.router.navigate(['/categories']); },
            error: err => { this.saveError = typeof err.error?.detail === 'string' ? err.error.detail :
                'No se pudo guardar la categoría. Tus datos se conservaron para reintentar.'; this.cdr.markForCheck(); }
        });
    }

    get isSaving(): boolean { return this.saving; }
    hasUnsavedChanges(): boolean { return this.form.dirty; }

    @HostListener('window:beforeunload', ['$event'])
    beforeUnload(event: BeforeUnloadEvent): void {
        if (this.form.dirty || this.saving) { event.preventDefault(); event.returnValue = ''; }
    }

    onCancel(): void { void this.router.navigate(['/categories']); }
}
