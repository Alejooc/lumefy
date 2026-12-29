import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { ApiService } from 'src/app/core/services/api.service';
import { Storefront, StorefrontAdminService } from 'src/app/core/services/storefront-admin.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';

interface Coupon {
  id: string;
  storefront_id: string;
  code: string;
  discount_type: 'PERCENT' | 'FIXED';
  value: number;
  minimum_amount: number;
  starts_at: string | null;
  ends_at: string | null;
  is_enabled: boolean;
  is_active: boolean;
}

interface CouponForm {
  storefront_id: string;
  code: string;
  discount_type: 'PERCENT' | 'FIXED';
  value: number;
  minimum_amount: number;
  starts_at: string;
  ends_at: string;
  is_enabled: boolean;
}

@Component({
  selector: 'app-ecommerce-coupons',
  standalone: true,
  imports: [PanelTableDirective, PanelPaginationComponent, PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule],
  templateUrl: './ecommerce-coupons.component.html',
  styleUrls: ['./ecommerce-shared.component.scss', './ecommerce-coupons.component.scss']
})
export class EcommerceCouponsComponent implements OnInit {
  private api = inject(ApiService);
  private storefrontService = inject(StorefrontAdminService);
  private permissions = inject(PermissionService);
  private swal = inject(SweetAlertService);

  storefronts: Storefront[] = [];
  coupons: Coupon[] = [];
  selectedStorefrontId = '';
  editingCouponId: string | null = null;
  loading = false;
  saving = false;
  errorMessage = '';
  listError = '';
  searchDraft = '';
  search = '';
  enabledFilter = '';
  page = 0;
  readonly pageSize = 25;
  hasNext = false;
  private listRequest = 0;

  form: CouponForm = this.emptyForm();

  ngOnInit(): void {
    if (!this.permissions.hasPermission('manage_storefront_promotions')) {
      this.errorMessage = 'No tienes permiso para administrar cupones.';
      return;
    }
    this.loading = true;
    this.storefrontService.getStorefronts().subscribe({
      next: (storefronts) => {
        this.storefronts = storefronts;
        this.selectedStorefrontId = storefronts[0]?.id || '';
        this.form.storefront_id = this.selectedStorefrontId;
        this.loadCoupons();
      },
      error: (err) => this.showError(err)
    });
  }

  loadCoupons(): void {
    if (!this.selectedStorefrontId) {
      this.coupons = [];
      this.loading = false;
      return;
    }
    this.loading = true;
    this.listError = '';
    const request = ++this.listRequest;
    this.api.get<Coupon[]>('/storefront/coupons/', {
      storefront_id: this.selectedStorefrontId, search: this.search || undefined,
      enabled: this.enabledFilter === '' ? undefined : this.enabledFilter === 'true',
      skip: this.page * this.pageSize, limit: this.pageSize + 1
    }, true).subscribe({
      next: (coupons) => {
        if (request !== this.listRequest) return;
        this.hasNext = coupons.length > this.pageSize;
        this.coupons = coupons.slice(0, this.pageSize);
        this.loading = false;
        this.errorMessage = '';
      },
      error: (err) => {
        if (request !== this.listRequest) return;
        this.loading = false;
        this.listError = err?.error?.detail || 'No se pudieron cargar los cupones.';
      }
    });
  }

  applyFilters(): void {
    this.search = this.searchDraft.trim();
    this.page = 0;
    this.loadCoupons();
  }

  clearFilters(): void {
    this.searchDraft = '';
    this.enabledFilter = '';
    this.applyFilters();
  }

  changePage(delta: number): void {
    if (this.loading || (delta > 0 && !this.hasNext) || this.page + delta < 0) return;
    this.page += delta;
    this.loadCoupons();
  }

  onStorefrontChange(): void {
    this.page = 0;
    this.searchDraft = '';
    this.search = '';
    this.enabledFilter = '';
    this.form.storefront_id = this.selectedStorefrontId;
    this.cancelEdit();
    this.loadCoupons();
  }

  startEdit(coupon: Coupon): void {
    this.editingCouponId = coupon.id;
    this.form = {
      storefront_id: coupon.storefront_id,
      code: coupon.code,
      discount_type: coupon.discount_type,
      value: coupon.value,
      minimum_amount: coupon.minimum_amount,
      starts_at: this.toDateTimeInput(coupon.starts_at),
      ends_at: this.toDateTimeInput(coupon.ends_at),
      is_enabled: coupon.is_enabled
    };
    this.selectedStorefrontId = coupon.storefront_id;
  }

  cancelEdit(): void {
    this.errorMessage = '';
    this.editingCouponId = null;
    this.form = this.emptyForm();
    this.form.storefront_id = this.selectedStorefrontId;
  }

  saveCoupon(): void {
    if (this.saving) return;
    if (!this.form.storefront_id || !this.form.code.trim() || !Number.isFinite(this.form.value) || this.form.value <= 0 ||
        !Number.isFinite(this.form.minimum_amount) || this.form.minimum_amount < 0) {
      this.errorMessage = 'Completa tienda, código y valor del cupón.';
      return;
    }
    if (this.form.discount_type === 'PERCENT' && this.form.value > 100) {
      this.errorMessage = 'El descuento porcentual no puede superar 100.';
      return;
    }
    if (this.form.starts_at && this.form.ends_at && this.form.starts_at > this.form.ends_at) {
      this.errorMessage = 'La fecha inicial no puede ser posterior a la fecha final.';
      return;
    }
    this.saving = true;
    this.errorMessage = '';
    const payload = {
      ...this.form,
      code: this.form.code.trim().toUpperCase(),
      starts_at: this.toIsoOrNull(this.form.starts_at),
      ends_at: this.toIsoOrNull(this.form.ends_at)
    };
    const request = this.editingCouponId
      ? this.api.put<Coupon>(`/storefront/coupons/${this.editingCouponId}`, payload, true)
      : this.api.post<Coupon>('/storefront/coupons/', payload, undefined, true);
    request.subscribe({
      next: () => {
        this.saving = false;
        this.cancelEdit();
        this.page = 0;
        this.loadCoupons();
      },
      error: (err) => {
        this.saving = false;
        this.showError(err);
      }
    });
  }

  disableCoupon(coupon: Coupon): void {
    this.swal.confirm(
      '¿Desactivar cupón?',
      `El código ${coupon.code} dejará de aplicarse en el checkout. Podrás conservarlo como referencia.`
    ).then((result) => {
      if (!result.isConfirmed) {
        return;
      }
      this.saving = true;
      this.api.delete<Coupon>(`/storefront/coupons/${coupon.id}`, true).subscribe({
        next: () => {
          this.saving = false;
          this.loadCoupons();
        },
        error: (err) => {
          this.saving = false;
          this.showError(err);
        }
      });
    });
  }

  storefrontName(storefrontId: string): string {
    return this.storefronts.find((storefront) => storefront.id === storefrontId)?.name || 'Tienda';
  }

  private emptyForm(): CouponForm {
    return {
      storefront_id: '',
      code: '',
      discount_type: 'PERCENT',
      value: 10,
      minimum_amount: 0,
      starts_at: '',
      ends_at: '',
      is_enabled: true
    };
  }

  private toDateTimeInput(value: string | null): string {
    if (!value) return '';
    const date = new Date(value);
    return Number.isFinite(date.getTime())
      ? new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '';
  }

  private toIsoOrNull(value: string): string | null {
    return value ? new Date(value).toISOString() : null;
  }

  private showError(err: { error?: { detail?: string } }): void {
    this.loading = false;
    this.errorMessage = err?.error?.detail || 'No se pudieron cargar los cupones.';
  }
}
