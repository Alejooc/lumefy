import { Component, OnInit, inject } from '@angular/core';

import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { Plan, PlanService } from '../plan.service';
import Swal from 'src/app/theme/shared/services/panel-alert';

interface Company {
    id: string;
    name: string;
    valid_until?: string;
}

@Component({
    selector: 'app-company-form',
    standalone: false,
    templateUrl: './company-form.component.html'
})
export class CompanyFormComponent implements OnInit {
    private readonly draftStorageKey = 'lumefy_admin_company_draft_v1';
    companyForm: FormGroup;
    isEditMode = false;
    companyId: string | null = null;
    loading = false;
    companyLoadError = '';
    editRecordLoaded = true;
    private companyLoadRequestId = 0;
    plans: Plan[] = [];
    plansLoading = false;

    hasUnsavedChanges(): boolean {
        return this.companyForm.dirty && !this.loading;
    }

    private fb = inject(FormBuilder);
    private api = inject(ApiService);
    private planService = inject(PlanService);
    private route = inject(ActivatedRoute);
    private router = inject(Router);

    constructor() {
        this.companyForm = this.fb.group({
            name: ['', Validators.required],
            tax_id: [''],
            address: [''],
            email: ['', Validators.email],
            phone: [''],
            plan: ['', Validators.required],
            valid_until: [''],
            is_active: [true],
            // Admin user fields (only for create mode)
            admin_name: ['Administrador', Validators.required],
            admin_email: ['', [Validators.required, Validators.email]],
            admin_password: ['', [Validators.required, Validators.minLength(6)]]
        });
    }

    ngOnInit() {
        this.loadPlans();
        this.route.paramMap.subscribe(params => {
            this.companyId = params.get('id');
            if (this.companyId) {
                this.isEditMode = true;
                this.editRecordLoaded = false;
                this.loadCompany(this.companyId);
                // Remove admin fields validation in edit mode
                this.companyForm.get('admin_name')?.clearValidators();
                this.companyForm.get('admin_email')?.clearValidators();
                this.companyForm.get('admin_password')?.clearValidators();
                this.companyForm.get('admin_name')?.updateValueAndValidity();
                this.companyForm.get('admin_email')?.updateValueAndValidity();
                this.companyForm.get('admin_password')?.updateValueAndValidity();
            } else {
                this.restoreDraft();
            }
        });
    }

    private restoreDraft(): void {
        try {
            const raw = sessionStorage.getItem(this.draftStorageKey);
            if (!raw) return;
            const draft = JSON.parse(raw) as Record<string, unknown>;
            const { name, tax_id, address, email, phone, plan, valid_until, is_active, admin_name, admin_email } = draft;
            this.companyForm.patchValue({ name, tax_id, address, email, phone, plan, valid_until, is_active, admin_name, admin_email });
            this.companyForm.get('admin_password')?.reset('');
        } catch {
            sessionStorage.removeItem(this.draftStorageKey);
        }
    }

    openPlanCreation(): void {
        const draft = { ...this.companyForm.getRawValue() };
        delete draft.admin_password;
        sessionStorage.setItem(this.draftStorageKey, JSON.stringify(draft));
        this.companyForm.markAsPristine();
        void this.router.navigate(['/admin/plans/new'], { queryParams: { returnTo: '/admin/companies/new' } });
    }

    cancelForm(): void {
        sessionStorage.removeItem(this.draftStorageKey);
        void this.router.navigate(['/admin/companies']);
    }

    loadCompany(id: string) {
        const requestId = ++this.companyLoadRequestId;
        this.loading = true;
        this.companyLoadError = '';
        this.api.get<Company>(`/admin/companies/${id}`).subscribe({
            next: (company) => {
                if (requestId !== this.companyLoadRequestId || this.companyId !== id) return;
                if (company) {
                    if (company.valid_until) {
                        company.valid_until = company.valid_until.split('T')[0]; // Format YYYY-MM-DD for input[date]
                    }
                    this.companyForm.patchValue(company);
                    this.editRecordLoaded = true;
                } else {
                    this.editRecordLoaded = false;
                    this.companyLoadError = 'No se encontró esta empresa en el listado disponible.';
                }
                this.loading = false;
            },
            error: () => {
                if (requestId !== this.companyLoadRequestId || this.companyId !== id) return;
                this.loading = false;
                this.editRecordLoaded = false;
                this.companyLoadError = 'No se pudieron cargar los datos guardados de la empresa.';
            }
        });
    }

    retryCompanyLoad(): void {
        if (this.companyId) this.loadCompany(this.companyId);
    }

    private loadPlans() {
        this.plansLoading = true;
        this.planService.getAllPlans().subscribe({
            next: (plans) => {
                this.plans = plans.filter(plan => plan.is_active);
                if (!this.isEditMode && this.plans.length === 1) {
                    this.companyForm.patchValue({ plan: this.plans[0].code });
                }
                this.plansLoading = false;
            },
            error: () => {
                this.plansLoading = false;
                Swal.fire('No se pudieron cargar los planes', 'Crea y activa al menos un plan antes de registrar empresas.', 'error');
            }
        });
    }

    onSubmit() {
        if (this.loading) return;
        if (this.isEditMode && !this.editRecordLoaded) return;
        if (!this.isEditMode && this.plans.length === 0) {
            Swal.fire('No hay planes activos', 'Crea y activa al menos un plan antes de registrar una empresa.', 'warning');
            return;
        }
        if (this.companyForm.invalid) {
            this.companyForm.markAllAsTouched();
            return;
        }

        this.loading = true;
        const data = this.companyForm.value;

        if (this.isEditMode && this.companyId) {
            // Remove admin fields from update payload
            const updateData = { ...data };
            delete updateData.admin_name;
            delete updateData.admin_email;
            delete updateData.admin_password;
            this.api.put(`/admin/companies/${this.companyId}`, updateData).subscribe({
                next: () => {
                    this.companyForm.markAsPristine();
                    Swal.fire('Actualizado', 'Empresa actualizada correctamente', 'success');
                    this.router.navigate(['/admin/companies']);
                },
                error: () => {
                    this.loading = false;
                    Swal.fire('Error', 'No se pudo actualizar', 'error');
                }
            });
        } else {
            Swal.fire({
                icon: 'question',
                title: 'Revisar empresa',
                text: `${data.name} · Plan ${data.plan} · Acceso inicial: ${data.admin_email}. El correo de contacto es ${data.email || 'no especificado'}.`,
                showCancelButton: true,
                confirmButtonText: 'Crear empresa',
                cancelButtonText: 'Volver a editar'
            }).then((result) => {
                if (!result.isConfirmed) {
                    this.loading = false;
                    return;
                }
                this.api.post('/admin/companies', data).subscribe({
                    next: () => {
                        this.companyForm.markAsPristine();
                        sessionStorage.removeItem(this.draftStorageKey);
                        Swal.fire('Empresa creada', `Se creó ${data.name}. El acceso inicial pertenece a ${data.admin_email}.`, 'success');
                        this.router.navigate(['/admin/companies']);
                    },
                    error: (err) => {
                        this.loading = false;
                        Swal.fire('Error', 'No se pudo crear: ' + (err.error?.detail || err.message), 'error');
                    }
                });
            });
        }
    }
}
