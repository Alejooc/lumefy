import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';

import { FormBuilder, FormGroup, Validators, ReactiveFormsModule, FormsModule } from '@angular/forms';
import { Router, ActivatedRoute, RouterModule } from '@angular/router';
import { PlanService } from '../plan.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import Swal from 'src/app/theme/shared/services/panel-alert';

const EDITABLE_PLAN_LIMITS = ['users', 'products', 'branches', 'storefronts', 'apps'] as const;

export function mergePlanLimits(
    existing: Record<string, unknown>,
    edited: Record<string, unknown>
): Record<string, unknown> {
    const limits = { ...existing };
    for (const key of EDITABLE_PLAN_LIMITS) {
        const rawValue = edited[key];
        limits[key] = rawValue === null || rawValue === undefined || rawValue === ''
            ? null
            : Number(rawValue);
    }
    return limits;
}

@Component({
    selector: 'app-plan-form',
    standalone: true,
    imports: [PanelHeaderComponent, ReactiveFormsModule, RouterModule, SharedModule, FormsModule], // SharedModule likely exports CardComponent etc.
    templateUrl: './plan-form.component.html'
})
export class PlanFormComponent implements OnInit {
    planForm: FormGroup;
    loading = false;
    isEditing = false;
    planId: string | null = null;
    planLimits: Record<string, unknown> = {};
    loadError = '';

    private fb = inject(FormBuilder);
    private planService = inject(PlanService);
    private router = inject(Router);
    private route = inject(ActivatedRoute);
    private cdr = inject(ChangeDetectorRef);

    // Dynamic Features List
    featuresList: string[] = [];
    saveError = '';
    newFeatureText: string = '';

    constructor() {
        this.planForm = this.fb.group({
            name: ['', Validators.required],
            code: ['', Validators.required],
            description: [''],
            button_text: [''],
            price: [0, [Validators.required, Validators.min(0)]],
            currency: ['USD', Validators.required],
            duration_days: [30, [Validators.required, Validators.min(1)]],
            is_active: [true],
            is_public: [true],
            // Blank means unlimited, matching PlanLimitChecker's null/absent contract.
            limit_users: [null, [Validators.min(0), Validators.pattern(/^\d+$/)]],
            limit_products: [null, [Validators.min(0), Validators.pattern(/^\d+$/)]],
            limit_branches: [null, [Validators.min(0), Validators.pattern(/^\d+$/)]],
            limit_storefronts: [null, [Validators.min(0), Validators.pattern(/^\d+$/)]],
            limit_apps: [null, [Validators.min(0), Validators.pattern(/^\d+$/)]]
        });
    }

    ngOnInit() {
        this.route.paramMap.subscribe(params => {
            const id = params.get('id');
            if (id) {
                this.isEditing = true;
                this.planId = id;
                this.loadPlan(id);
            }
        });
    }

    loadPlan(id: string) {
        this.loading = true;
        this.loadError = '';
        this.planService.getAllPlans(true).subscribe({
          next: plans => {
            const plan = plans.find(p => p.id === id);
            if (plan) {
                this.planLimits = { ...(plan.limits || {}) };
                this.planForm.patchValue({
                    name: plan.name,
                    code: plan.code,
                    description: plan.description,
                    button_text: plan.button_text,
                    price: plan.price,
                    currency: plan.currency,
                    duration_days: plan.duration_days,
                    is_active: plan.is_active,
                    is_public: plan.is_public,
                    limit_users: plan.limits?.['users'] ?? null,
                    limit_products: plan.limits?.['products'] ?? null,
                    limit_branches: plan.limits?.['branches'] ?? null,
                    limit_storefronts: plan.limits?.['storefronts'] ?? null,
                    limit_apps: plan.limits?.['apps'] ?? null
                });

                // Load Features (Handle Legacy Dict vs New Array)
                this.featuresList = [];
                if (plan.features) {
                    if (Array.isArray(plan.features)) {
                        this.featuresList = plan.features;
                    } else if (typeof plan.features === 'object') {
                        // Convert legacy dict keys to list
                        this.featuresList = Object.keys(plan.features);
                    }
                }

                this.loading = false;
                this.cdr.detectChanges();
            } else {
                this.loadError = 'No encontramos el plan solicitado.';
                this.loading = false;
                this.cdr.detectChanges();
            }
          },
          error: () => {
            this.loadError = 'No se pudo cargar el plan. Reintenta antes de guardar cambios.';
            this.loading = false;
            this.cdr.detectChanges();
          }
        });
    }

    addFeature() {
        if (this.newFeatureText.trim()) {
            this.featuresList.push(this.newFeatureText.trim());
            this.newFeatureText = '';
            this.planForm.markAsDirty();
        }
    }

    removeFeature(index: number) {
        this.featuresList.splice(index, 1);
        this.planForm.markAsDirty();
    }

    hasUnsavedChanges(): boolean { return this.planForm.dirty; }

    fieldError(name: string): string {
        const control = this.planForm.get(name);
        if (!control?.invalid || !control.touched) return '';
        if (control.hasError('required')) return 'Este campo es obligatorio.';
        if (control.hasError('min')) return 'El valor es inferior al mínimo permitido.';
        if (control.hasError('pattern')) return 'Introduce un número entero igual o mayor que cero.';
        return 'Revisa el valor de este campo.';
    }

    // Capture enter key in input to prevent submit and add feature instead
    onFeatureKeydown(event: KeyboardEvent) {
        if (event.key === 'Enter') {
            event.preventDefault();
            this.addFeature();
        }
    }

    onSubmit() {
        if (this.planForm.invalid || this.loading || this.loadError) return;
        this.saveError = '';

        this.loading = true;
        const formVal = this.planForm.value;

        // Transform limits back to dict
        const limits = mergePlanLimits(this.planLimits, {
            users: formVal.limit_users,
            products: formVal.limit_products,
            branches: formVal.limit_branches,
            storefronts: formVal.limit_storefronts,
            apps: formVal.limit_apps
        });

        const payload = {
            ...formVal,
            limits: limits,
            features: this.featuresList // Send simple list of strings
        };
        // Remove flat limit fields
        delete payload.limit_users;
        delete payload.limit_branches;
        delete payload.limit_products;
        delete payload.limit_storefronts;
        delete payload.limit_apps;

        const request$ = this.isEditing && this.planId
            ? this.planService.updatePlan(this.planId, payload, true)
            : this.planService.createPlan(payload, true);

        request$.subscribe({
            next: () => {
                this.loading = false;
                this.planForm.markAsPristine();
                this.cdr.detectChanges();
                Swal.fire('Guardado', 'Plan guardado exitosamente', 'success').then(() => {
                    const returnTo = this.route.snapshot.queryParamMap.get('returnTo');
                    this.router.navigate(returnTo === '/admin/companies/new' ? [returnTo] : ['/admin/plans']);
                });
            },
            error: (err) => {
                this.loading = false;
                this.saveError = err.error?.detail || 'No se pudo guardar el plan. Tus cambios se conservaron.';
                this.cdr.detectChanges();
            }
        });
    }
}
