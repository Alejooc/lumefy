import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { AdminService } from '../admin.service';
import { AuthService } from 'src/app/core/services/auth.service';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';

interface Company {
    id: string;
    name: string;
    logo_url?: string;
    tax_id?: string;
    plan?: 'FREE' | 'PRO' | 'ENTERPRISE' | string;
    is_active?: boolean;
    email?: string;
    valid_until?: string;
}

@Component({
    selector: 'app-company-list',
    standalone: false, // Part of AdminModule
    templateUrl: './company-list.component.html',
    styleUrls: ['./company-list.component.scss']
})
export class CompanyListComponent implements OnInit, OnDestroy {
    companies: Company[] = [];
    searchTerm = '';
    pageIndex = 0;
    readonly pageSize = 50;
    hasNextPage = false;
    private request?: Subscription;
    private searchTimer?: ReturnType<typeof setTimeout>;
    loading = false;
    loadError = '';
    impersonatingId: string | null = null;

    private api = inject(ApiService);
    private adminService = inject(AdminService);
    private authService = inject(AuthService);
    private router = inject(Router);
    private cdr = inject(ChangeDetectorRef);

    ngOnInit() {
        this.loadCompanies();
    }

    get visibleCompanies(): Company[] { return this.companies; }

    searchChanged(value: string) {
        this.searchTerm = value;
        this.pageIndex = 0;
        this.request?.unsubscribe();
        clearTimeout(this.searchTimer);
        this.loading = true;
        this.searchTimer = setTimeout(() => this.loadCompanies(), 250);
    }

    loadCompanies() {
        this.request?.unsubscribe();
        this.loading = true;
        this.loadError = '';
        this.request = this.api.get<Company[]>('/admin/companies', {
            skip: this.pageIndex * this.pageSize, limit: this.pageSize + 1, search: this.searchTerm.trim() || undefined
        }).subscribe({
            next: (data) => {
                this.hasNextPage = data.length > this.pageSize;
                this.companies = data.slice(0, this.pageSize);
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                this.loadError = 'No se pudieron cargar las empresas.';
                this.loading = false;
                this.cdr.detectChanges();
            }
        });
    }

    previousPage() {
        if (this.loading || !this.pageIndex) return;
        this.pageIndex--;
        this.loadCompanies();
    }

    nextPage() {
        if (this.loading || !this.hasNextPage) return;
        this.pageIndex++;
        this.loadCompanies();
    }

    ngOnDestroy() {
        clearTimeout(this.searchTimer);
        this.request?.unsubscribe();
    }

    impersonate(company: Company) {
        if (this.impersonatingId) return;
        Swal.fire({
            title: '¿Iniciar sesión como administrador?',
            text: `Entrarás a la cuenta de ${company.name}`,
            input: 'textarea',
            inputLabel: 'Motivo de soporte',
            inputPlaceholder: 'Describe por qué necesitas acceder a esta empresa',
            inputValidator: (value) => value?.trim().length >= 3
                ? undefined
                : 'Indica un motivo de al menos 3 caracteres.',
            icon: 'warning',
            showCancelButton: true,
            focusCancel: true, reverseButtons: true,
            confirmButtonText: 'Sí, entrar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.impersonatingId = company.id;
                this.adminService.impersonateCompany(company.id, result.value.trim()).subscribe({
                    next: (res) => {
                        this.authService.startImpersonation(res.access_token).subscribe({
                            next: () => {
                                this.impersonatingId = null;
                                Swal.fire(
                                    'Sesión delegada iniciada',
                                    `Ahora estás operando como ${res.user.email}`,
                                    'success'
                                ).then(() => {
                                    this.router.navigate(['/dashboard/default']);
                                });
                            },
                            error: (err) => {
                                this.impersonatingId = null;
                                Swal.fire('Error', err.error?.detail || 'No se pudo cargar la sesión delegada', 'error');
                                this.cdr.detectChanges();
                            }
                        });
                    },
                    error: (err) => {
                        this.impersonatingId = null;
                        Swal.fire('Error', err.error?.detail || 'No se pudo iniciar sesión', 'error');
                        this.cdr.detectChanges();
                    }
                });
            }
        });
    }

    extendSubscription(company: Company) {
        this.router.navigate(['/admin/billing'], { queryParams: { company_id: company.id } });
    }
}
