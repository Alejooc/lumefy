import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { EcommerceContextService } from 'src/app/core/services/ecommerce-context.service';
import { PermissionService } from 'src/app/core/services/permission.service';
import { Storefront, StorefrontAdminService } from 'src/app/core/services/storefront-admin.service';
import { SweetAlertService } from 'src/app/theme/shared/services/sweet-alert.service';

type CheckoutSettings = {
  allow_guest_checkout: boolean;
  checkout_mode: string;
  enable_order_notes: boolean;
  require_phone: boolean;
  show_delivery_estimate: boolean;
  flat_shipping_rate: number;
  free_shipping_threshold: number;
  tax_rate: number;
  tax_included: boolean;
  tax_shipping: boolean;
  appearance: CheckoutAppearance;
};

type CheckoutAppearance = {
  background_color: string;
  card_background_color: string;
  accent_color: string;
  accent_text_color: string;
  field_background_color: string;
  border_color: string;
  radius: number;
  layout: 'split' | 'stacked';
  show_logo: boolean;
  show_brand_name: boolean;
};

@Component({
  selector: 'app-ecommerce-checkout',
  standalone: true,
  imports: [PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule],
  templateUrl: './ecommerce-checkout.component.html',
  styleUrls: ['./ecommerce-shared.component.scss', './ecommerce-checkout.component.scss']
})
export class EcommerceCheckoutComponent implements OnInit {
  private storefrontService = inject(StorefrontAdminService);
  private context = inject(EcommerceContextService);
  private permissions = inject(PermissionService);
  private swal = inject(SweetAlertService);

  loading = false;
  saving = false;
  loadError = '';
  storefronts: Storefront[] = [];
  selectedStorefrontId = '';
  storefront: Storefront | null = null;
  form: CheckoutSettings = this.createForm();

  readonly checkoutModeOptions = [
    { value: 'guest', label: 'Invitados' },
    { value: 'optional_account', label: 'Cuenta opcional' },
    { value: 'required_account', label: 'Cuenta obligatoria' }
  ];

  readonly checkoutLayoutOptions = [
    { value: 'split', label: 'Formulario y resumen lado a lado' },
    { value: 'stacked', label: 'Formulario y resumen uno debajo del otro' }
  ];

  ngOnInit(): void {
    if (!this.permissions.hasPermission('manage_storefront_payments')) {
      this.swal.error('Sin permiso', 'No puedes administrar ecommerce.');
      return;
    }
    this.loadStorefronts();
  }

  loadStorefronts(): void {
    this.loading = true;
    this.loadError = '';
    this.storefrontService.getStorefronts().subscribe({
      next: (storefronts) => {
        this.storefronts = storefronts;
        this.selectedStorefrontId = this.context.resolveSelectedStorefront(storefronts);
        this.applySelectedStorefront();
        this.loading = false;
      },
      error: (err) => {
        this.loading = false;
        this.loadError = err?.error?.detail || 'No se pudo cargar la configuración de compra.';
      }
    });
  }

  onStorefrontChange(): void {
    this.context.setSelectedStorefrontId(this.selectedStorefrontId);
    this.applySelectedStorefront();
  }

  save(): void {
    if (!this.storefront || this.saving || this.validationError) {
      return;
    }

    this.saving = true;
    this.storefrontService
      .updateStorefront(this.storefront.id, {
        checkout_settings: { ...this.form }
      })
      .subscribe({
        next: () => {
          this.saving = false;
          this.swal.success('Checkout guardado');
          this.loadStorefronts();
        },
        error: (err) => {
          this.saving = false;
          this.swal.error('Error', err?.error?.detail || 'No se pudo guardar el checkout.');
        }
      });
  }

  get validationError(): string {
    const { flat_shipping_rate, free_shipping_threshold, tax_rate, appearance } = this.form;
    if (![flat_shipping_rate, free_shipping_threshold, tax_rate, appearance.radius].every(value =>
      typeof value === 'number' && Number.isFinite(value) && value >= 0))
      return 'Ingresa importes y medidas válidos, mayores o iguales a cero.';
    if (tax_rate > 100 || appearance.radius > 24)
      return 'El impuesto debe estar entre 0 y 100 y el radio entre 0 y 24.';
    const colors = [appearance.background_color, appearance.card_background_color, appearance.accent_color,
      appearance.accent_text_color, appearance.field_background_color, appearance.border_color];
    if (!colors.every(color => /^#[0-9a-f]{6}$/i.test(color)))
      return 'Usa códigos de color hexadecimales de seis dígitos, por ejemplo #FFFFFF.';
    return '';
  }

  resetChanges(): void {
    if (!this.saving) this.applySelectedStorefront();
  }

  private applySelectedStorefront(): void {
    this.storefront = this.storefronts.find((item) => item.id === this.selectedStorefrontId) || null;
    this.form = this.normalizeSettings(this.storefront?.checkout_settings);
  }

  private normalizeSettings(settings: Record<string, unknown> | undefined): CheckoutSettings {
    const appearance = (settings?.['appearance'] && typeof settings['appearance'] === 'object'
      ? settings['appearance']
      : {}) as Record<string, unknown>;
    return {
      allow_guest_checkout: true,
      checkout_mode: 'guest',
      enable_order_notes: true,
      require_phone: false,
      show_delivery_estimate: true,
      flat_shipping_rate: 0,
      free_shipping_threshold: 0,
      tax_rate: 0,
      tax_included: false,
      tax_shipping: false,
      ...(settings || {}),
      appearance: {
        background_color: '#F4F6FB',
        card_background_color: '#FFFFFF',
        accent_color: '#3C50E0',
        accent_text_color: '#FFFFFF',
        field_background_color: '#F8FAFC',
        border_color: '#D9E1EC',
        radius: 12,
        layout: 'split',
        show_logo: true,
        show_brand_name: true,
        ...(appearance || {})
      } as CheckoutAppearance,
    } as CheckoutSettings;
  }

  private createForm(): CheckoutSettings {
    return this.normalizeSettings(undefined);
  }
}
