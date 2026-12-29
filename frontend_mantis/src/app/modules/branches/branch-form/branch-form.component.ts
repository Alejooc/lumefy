import { PanelFormActionsDirective, PanelSectionDirective } from '../../../theme/shared/components/panel-layout.directives';
import { PanelFormDirective } from '../../../theme/shared/components/panel-form.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';

import { FormBuilder, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import Swal from 'src/app/theme/shared/services/panel-alert';

interface BranchFormItem {
    id: string;
    name: string;
    address?: string;
    phone?: string;
    is_warehouse: boolean;
    allow_pos: boolean;
}

@Component({
    selector: 'app-branch-form',
    standalone: true,
    imports: [PanelFormActionsDirective, PanelSectionDirective, PanelFormDirective, PanelActionDirective, PanelHeaderComponent, ReactiveFormsModule, RouterModule],
    templateUrl: './branch-form.component.html'
})
export class BranchFormComponent implements OnInit, OnDestroy {
    branchForm: FormGroup;
    isEditMode = false;
    branchId: string | null = null;
    loading = false;
    branchLoadError = '';
    saveError = '';
    editRecordLoaded = true;
    private branchLoadRequestId = 0;

    private fb = inject(FormBuilder);
    private api = inject(ApiService);
    private route = inject(ActivatedRoute);
    private router = inject(Router);

    constructor() {
        this.branchForm = this.fb.group({
            name: ['', Validators.required],
            address: [''],
            phone: [''],
            is_warehouse: [true],
            allow_pos: [true]
        });
    }

    ngOnInit() {
        this.route.paramMap.subscribe(params => {
            this.branchId = params.get('id');
            if (this.branchId) {
                this.isEditMode = true;
                this.editRecordLoaded = false;
                this.loadBranch(this.branchId);
            }
        });
    }

    loadBranch(id: string) {
        const requestId = ++this.branchLoadRequestId;
        this.loading = true;
        this.branchLoadError = '';
        this.api.get<BranchFormItem>(`/branches/${id}`, undefined, true).subscribe({
            next: (branch: BranchFormItem) => {
                if (requestId !== this.branchLoadRequestId || this.branchId !== id) return;
                if (branch?.id === id) {
                    this.branchForm.patchValue(branch);
                    this.branchForm.markAsPristine();
                    this.editRecordLoaded = true;
                } else {
                    this.editRecordLoaded = false;
                    this.branchLoadError = 'No se encontró esta sucursal.';
                }
                this.loading = false;
            },
            error: () => {
                if (requestId !== this.branchLoadRequestId || this.branchId !== id) return;
                this.loading = false;
                this.editRecordLoaded = false;
                this.branchLoadError = 'No se pudieron cargar los datos guardados de la sucursal.';
            }
        });
    }

    retryBranchLoad(): void {
        if (this.branchId) this.loadBranch(this.branchId);
    }

    get isSaving(): boolean { return this.loading; }
    hasUnsavedChanges(): boolean { return this.branchForm.dirty; }
    ngOnDestroy(): void { this.branchLoadRequestId++; }

    @HostListener('window:beforeunload', ['$event'])
    beforeUnload(event: BeforeUnloadEvent): void {
        if (this.branchForm.dirty || this.loading) { event.preventDefault(); event.returnValue = ''; }
    }

    get returnPath(): string {
        return this.router.url?.startsWith('/management/branches') ? '/management/branches' : '/branches';
    }

    private returnToList(): void { void this.router.navigate([this.returnPath]); }

    onSubmit() {
        if (this.isEditMode && !this.editRecordLoaded) return;
        if (this.loading) return;
        if (this.branchForm.invalid) { this.branchForm.markAllAsTouched(); return; }

        this.loading = true;
        this.saveError = '';
        const data = this.branchForm.value;

        if (this.isEditMode && this.branchId) {
            this.api.put(`/branches/${this.branchId}`, data, true).subscribe({
                next: () => {
                    this.loading = false;
                    this.branchForm.markAsPristine();
                    Swal.fire('Actualizado', 'Sucursal actualizada', 'success');
                    this.returnToList();
                },
                error: (err) => {
                    this.loading = false;
                    this.saveError = err.error?.detail || 'No se pudo actualizar la sucursal. Tus datos se conservaron.';
                }
            });
        } else {
            this.api.post('/branches', data, undefined, true).subscribe({
                next: () => {
                    this.loading = false;
                    this.branchForm.markAsPristine();
                    Swal.fire('Creado', 'Sucursal creada', 'success');
                    this.returnToList();
                },
                error: (err) => {
                    this.loading = false;
                    this.saveError = err.error?.detail || 'No se pudo crear la sucursal. Tus datos se conservaron.';
                }
            });
        }
    }
}
