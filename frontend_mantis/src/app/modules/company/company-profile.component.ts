import { PanelFormDirective } from '../../theme/shared/components/panel-form.directive';
import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, ElementRef, OnInit, ViewChild, inject } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { ApiService } from '../../core/services/api.service';
import { AuthService } from '../../core/services/auth.service';

type CompanyProfile = {
  id: string;
  name: string;
  tax_id?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  currency?: string | null;
  currency_symbol?: string | null;
  timezone?: string | null;
  logo_url?: string | null;
  valid_until?: string | null;
};

@Component({
  selector: 'app-company-profile',
  standalone: true,
  imports: [PanelFormDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, ReactiveFormsModule, RouterModule],
  templateUrl: './company-profile.component.html',
  styleUrl: './company-profile.component.scss'
})
export class CompanyProfileComponent implements OnInit {
  private fb = inject(FormBuilder);
  private api = inject(ApiService);
  private auth = inject(AuthService);

  loading = false;
  saving = false;
  loadError = '';
  saveError = '';
  saveSuccess = '';
  companyValidUntil: string | null = null;
  @ViewChild('profileFormElement') private profileFormElement?: ElementRef<HTMLFormElement>;

  readonly currencies = [
    { code: 'USD', symbol: '$' },
    { code: 'EUR', symbol: 'EUR' },
    { code: 'COP', symbol: '$' },
    { code: 'MXN', symbol: '$' },
    { code: 'PEN', symbol: 'S/' },
    { code: 'CLP', symbol: '$' }
  ];

  readonly timezones = [
    { value: 'America/Bogota', label: 'Bogotá (UTC−05:00)' },
    { value: 'UTC', label: 'UTC' },
    { value: 'America/Mexico_City', label: 'Ciudad de México' },
    { value: 'America/Lima', label: 'Lima' },
    { value: 'America/Santiago', label: 'Santiago' },
    { value: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires' },
    { value: 'Europe/Madrid', label: 'Madrid' }
  ];

  profileForm = this.fb.group({
    name: ['', [Validators.required, Validators.maxLength(120)]],
    tax_id: [''],
    address: [''],
    phone: [''],
    email: ['', [Validators.email]],
    website: [''],
    currency: ['USD', [Validators.required]],
    currency_symbol: ['$', [Validators.required, Validators.maxLength(10)]],
    timezone: ['America/Bogota', [Validators.required]],
    logo_url: ['']
  });

  ngOnInit(): void {
    this.loadCompanyProfile();

    this.profileForm.get('currency')?.valueChanges.subscribe((code) => {
      const currency = this.currencies.find((item) => item.code === code);
      if (currency && !this.profileForm.get('currency_symbol')?.dirty) {
        this.profileForm.patchValue({ currency_symbol: currency.symbol }, { emitEvent: false });
      }
    });
  }

  loadCompanyProfile(): void {
    this.loading = true;
    this.loadError = '';
    this.api.get<CompanyProfile>('/companies/me').subscribe({
      next: (company) => {
        this.companyValidUntil = company.valid_until || null; // Store for display
        this.profileForm.patchValue({
          name: company.name ?? '',
          tax_id: company.tax_id ?? '',
          address: company.address ?? '',
          phone: company.phone ?? '',
          email: company.email ?? '',
          website: company.website ?? '',
          currency: company.currency ?? 'USD',
          currency_symbol: company.currency_symbol ?? '$',
          timezone: company.timezone ?? 'America/Bogota',
          logo_url: company.logo_url ?? ''
        });
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.loadError = err?.error?.detail || 'No se pudo cargar el perfil de empresa. Revisa la conexión e inténtalo de nuevo.';
      }
    });
  }

  saveCompanyProfile(): void {
    if (this.profileForm.invalid) {
      this.profileForm.markAllAsTouched();
      requestAnimationFrame(() => this.profileFormElement?.nativeElement.querySelector<HTMLElement>('.ng-invalid:not(form)')?.focus());
      return;
    }

    this.saving = true;
    this.saveError = '';
    this.saveSuccess = '';
    const payload = this.profileForm.getRawValue();

    this.api.put<CompanyProfile>('/companies/me', payload).subscribe({
      next: () => {
        this.auth.fetchCompany().subscribe({
          next: () => {
            this.saving = false;
            this.saveSuccess = 'Perfil de empresa actualizado correctamente.';
          },
          error: () => {
            this.saving = false;
            this.saveSuccess = 'Perfil guardado. Los datos de sesión se actualizarán al recargar.';
          }
        });
      },
      error: (err) => {
        this.saving = false;
        this.saveError = err?.error?.detail || 'No se pudo guardar la información. Revisa los datos e inténtalo de nuevo.';
      }
    });
  }
}
