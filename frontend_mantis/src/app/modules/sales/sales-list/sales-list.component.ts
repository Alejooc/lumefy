import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { Component, DestroyRef, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom } from 'rxjs';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { NgbDropdownModule } from '@ng-bootstrap/ng-bootstrap';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { SaleService, Sale } from '../../../core/services/sale.service';
import { PermissionService } from '../../../core/services/permission.service';
import { ExportService } from '../../../core/services/export.service';
import { IntegrationService, IntegrationSource } from '../../../core/services/integration.service';
import { StorefrontAdminService, Storefront } from '../../../core/services/storefront-admin.service';
import { SkeletonComponent } from '../../../theme/shared/components/skeleton/skeleton.component';
import { RequestFeedbackComponent } from '../../../theme/shared/components/request-feedback/request-feedback.component';
import { AuthService } from '../../../core/services/auth.service';
import { AppMarketplaceService } from '../../../core/services/app-marketplace.service';
import { formatCompanyDate } from '../../../core/utils/company-date';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelToolbarDirective } from '../../../theme/shared/components/panel-layout.directives';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';

@Component({
    selector: 'app-sales-list',
    standalone: true,
    imports: [PanelTableDirective, CommonModule, RouterModule, FormsModule, NgbDropdownModule, SkeletonComponent, RequestFeedbackComponent, PanelHeaderComponent, PanelToolbarDirective, PanelActionDirective, PanelPaginationComponent],
    templateUrl: './sales-list.component.html',
    styles: [`
        .status-badge { font-size: 0.8rem; padding: 5px 10px; border-radius: 4px; }
        .bg-quote { background-color: #6c757d; color: white; }
        .bg-confirmed { background-color: #ffc107; color: black; }
        .bg-dispatched { background-color: #17a2b8; color: white; }
        .bg-delivered { background-color: #28a745; color: white; }
        .bg-cancelled { background-color: #dc3545; color: white; }
        .sales-filters-summary { cursor: pointer; font-weight: 600; }
        .sales-mobile-cards { display: none; }
        .sales-export-menu { display: inline-block; }
        @media (min-width: 768px) {
            .sales-filters > .sales-filters-body { display: block; }
            .sales-filters-summary { display: none; }
        }
        @media (max-width: 767.98px) {
            .panel-search { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .5rem; }
            .panel-search input { grid-column: 1 / -1; width: 100%; border-radius: .5rem !important; }
            .panel-search button { width: 100%; margin: 0 !important; border-radius: .5rem !important; }
            .panel-search button:only-of-type { grid-column: 1 / -1; }
            .sales-list-table { display: none; }
            .sales-mobile-cards { display: block; }
            .sales-list-header { align-items: stretch !important; flex-direction: column; gap: .75rem; }
            .sales-header-actions { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem; }
            .sales-header-actions > * { width: 100%; margin: 0 !important; }
            .sales-header-actions > .btn-primary { grid-column: 1 / -1; }
            .sales-export-menu > button { width: 100%; }
            .sales-card-grid { display: grid; grid-template-columns: 1fr 1fr; gap: .5rem .75rem; }
            .sales-card-grid > div { min-width: 0; }
            .sales-card-actions { display: flex; gap: .5rem; }
            .sales-card-actions > * { flex: 1; min-width: 0; }
            .sales-pagination { display: grid !important; grid-template-columns: 1fr 1fr; gap: .5rem; }
            .sales-pagination > span { grid-column: 1 / -1; grid-row: 1; text-align: center; }
            .sales-pagination > button { grid-row: 2; }
        }
    `]
})
export class SalesListComponent implements OnInit {
    sales: Sale[] = [];
    loading = false;
    loadError: string | null = null;
    filterStatus = '';
    filterStorefrontId = '';
    filterPaymentStatus = '';
    filterPaymentProvider = '';
    searchQuery = '';
    pendingOnly = false;
    filterBranchId = '';
    onlineOnly = false;
    storefronts: Storefront[] = [];
    storefrontsLoadError = '';
    elegantHomeSourcesLoadError = '';
    canCreateSales = false;
    canManageSales = false;
    canManageInventory = false;
    canManageCompany = false;
    elegantHomeSources: IntegrationSource[] = [];
    pageIndex = 0;
    pageSize = 50;
    hasNextPage = false;
    private salesRequestId = 0;

    // Inject services
    private saleService = inject(SaleService);
    private permissionService = inject(PermissionService);
    private cdr = inject(ChangeDetectorRef);
    private exportService = inject(ExportService);
    private integrationService = inject(IntegrationService);
    private storefrontAdminService = inject(StorefrontAdminService);
    private auth = inject(AuthService);
    private appMarketplace = inject(AppMarketplaceService);
    private route = inject(ActivatedRoute, { optional: true });
    private router = inject(Router, { optional: true });
    private destroyRef = inject(DestroyRef);

    get returnTo(): string {
        const query = new URLSearchParams();
        const values: Record<string, string> = { search: this.searchQuery, status: this.filterStatus,
            payment_status: this.filterPaymentStatus, payment_provider: this.filterPaymentProvider,
            storefront_id: this.filterStorefrontId, branch_id: this.filterBranchId,
            online_only: this.onlineOnly ? '1' : '', pending: this.pendingOnly ? '1' : '',
            page: this.pageIndex ? String(this.pageIndex) : '' };
        for (const [key, value] of Object.entries(values)) if (value) query.set(key, value);
        return query.size ? '/sales?' + query.toString() : '/sales';
    }

    get activeFilterCount(): number {
        return [this.filterStatus, this.filterPaymentStatus, this.filterPaymentProvider,
            this.filterStorefrontId, this.onlineOnly, this.pendingOnly, this.filterBranchId].filter(Boolean).length;
    }

    submitSearch(): void {
        this.loadSales();
    }

    clearSearch(): void {
        this.searchQuery = '';
        this.loadSales();
    }

    clearPendingFilter(): void {
        this.pendingOnly = false;
        this.filterBranchId = '';
        this.router?.navigate([], { relativeTo: this.route ?? undefined,
            queryParams: { pending: null, branch_id: null }, queryParamsHandling: 'merge', replaceUrl: true });
        this.loadSales();
    }

    formatSaleDate(value: string | null | undefined): string {
        return formatCompanyDate(value, this.auth.currentCompanyValue?.timezone || 'America/Bogota');
    }

    ngOnInit() {
        this.canCreateSales = this.permissionService.hasPermission('create_sales');
        this.canManageSales = this.permissionService.hasPermission('manage_sales');
        this.canManageInventory = this.permissionService.hasPermission('manage_inventory');
        this.canManageCompany = this.permissionService.hasPermission('manage_company');
        if (this.route) {
            const initial = this.route.snapshot.queryParamMap;
            this.searchQuery = initial.get('search') || '';
            this.filterStatus = initial.get('status') || '';
            this.filterPaymentStatus = initial.get('payment_status') || '';
            this.filterPaymentProvider = initial.get('payment_provider') || '';
            this.filterStorefrontId = this.canManageCompany ? initial.get('storefront_id') || '' : '';
            this.onlineOnly = initial.get('online_only') === '1';
            const page = Number(initial.get('page') || 0);
            this.pageIndex = Number.isInteger(page) && page >= 0 && page <= 10000 ? page : 0;
            this.pendingOnly = this.route.snapshot.queryParamMap.get('pending') === '1';
            this.filterBranchId = this.route.snapshot.queryParamMap.get('branch_id') || '';
            this.route.queryParamMap.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(params => {
                const pendingOnly = params.get('pending') === '1';
                const branchId = params.get('branch_id') || '';
                if (pendingOnly !== this.pendingOnly || branchId !== this.filterBranchId) {
                    this.pendingOnly = pendingOnly;
                    this.filterBranchId = branchId;
                    this.loadSales();
                }
            });
        }
        this.loadSales(false);
        if (this.canManageCompany) {
            this.loadElegantHomeSources();
        }
        if (this.permissionService.hasPermission('view_storefront')) {
            this.appMarketplace.getAvailability().subscribe({
                next: (apps) => {
                    if (apps.some((app) => app.slug === 'ecommerce' && app.is_enabled)) this.loadStorefronts();
                },
                error: () => {
                    // Storefront filtering is optional; don't trigger a global access error in Sales.
                }
            });
        }
    }

    loadStorefronts() {
        this.storefrontsLoadError = '';
        this.storefrontAdminService.getStorefronts(true).subscribe({
            next: (storefronts) => {
                this.storefronts = storefronts;
                this.cdr.detectChanges();
            },
            error: () => {
                this.storefrontsLoadError = 'No se pudieron consultar las tiendas disponibles para filtrar.';
            }
        });
    }

    loadElegantHomeSources() {
        this.elegantHomeSourcesLoadError = '';
        this.integrationService.listSources().subscribe({
            next: (sources) => {
                this.elegantHomeSources = sources.filter((source) => source.provider_key === 'eleganthome' && source.is_active);
            },
            error: () => {
                this.elegantHomeSourcesLoadError = 'No se pudo verificar la conexión con ElegantHome.';
            }
        });
    }

    async prepareSupplierOrder(sale: Sale) {
        try {
            const plan = await firstValueFrom(this.integrationService.supplierOrderPlan(sale.id));
            if (!plan.groups.length) {
                await Swal.fire('Sin líneas listas', 'Revisa las ofertas y conexiones de los proveedores.', 'info');
                return;
            }
            const options = Object.fromEntries(plan.groups.map((group, index) =>
                [group.source_id, `Proveedor ${index + 1} · ${group.order?.provider_status || group.order?.status || 'Sin enviar'} · ${group.lines.map(line => `${line.sku} × ${line.quantity}`).join(', ')}`]));
            const selection = await Swal.fire({
                title: 'Revisar abastecimiento', input: 'select', inputOptions: options,
                text: `${plan.pending.length} línea(s) pendientes de homologación. Selecciona un proveedor para enviar o consultar su orden de prueba.`,
                showCancelButton: true, confirmButtonText: 'Continuar', cancelButtonText: 'Cancelar'
            });
            if (!selection.isConfirmed || !selection.value) return;
            const group = plan.groups.find(item => item.source_id === selection.value);
            if (group?.order?.status === 'EXPORTED') {
                const tracking = await firstValueFrom(this.integrationService.refreshSupplierOrder(group.source_id, group.order.id));
                await Swal.fire('Seguimiento del proveedor', `${tracking.provider_status} · ${tracking.packages.map(p => `${p.id} ${p.tracking}`).join(', ') || 'Sin paquetes informados'}`, 'info');
                return;
            }
            const link = await firstValueFrom(this.integrationService.exportSale(selection.value, sale.id));
            await Swal.fire('Orden confirmada', link.external_number || link.external_order_id, 'success');
        } catch (err: unknown) {
            const detail = (err as { error?: { detail?: string } })?.error?.detail;
            await Swal.fire('No se pudo completar', detail || 'Revisa la conexión y vuelve a intentarlo.', 'error');
        }
    }

    async exportToElegantHome(sale: Sale) {
        if (sale.origin_channel === 'EXTERNAL_APP') return;
        if (this.elegantHomeSourcesLoadError) {
            await Swal.fire('Conexión sin verificar', 'Reintenta la consulta de integraciones antes de exportar la orden.', 'warning');
            return;
        }
        if (!this.elegantHomeSources.length) {
            await Swal.fire('Sin conexión', 'Instala ElegantHome y crea una conexión activa antes de exportar órdenes.', 'info');
            return;
        }
        let sourceId = this.elegantHomeSources[0].id;
        if (this.elegantHomeSources.length > 1) {
            const inputOptions: Record<string, string> = {};
            for (const source of this.elegantHomeSources) inputOptions[source.id] = source.name;
            const selection = await Swal.fire({
                title: 'Elige la conexión ElegantHome',
                input: 'select',
                inputOptions,
                inputValue: sourceId,
                showCancelButton: true,
                confirmButtonText: 'Exportar',
                cancelButtonText: 'Cancelar'
            });
            if (!selection.isConfirmed || !selection.value) return;
            sourceId = selection.value;
        }
        const confirmation = await Swal.fire({
            title: 'Crear orden en ElegantHome',
            text: 'La API externa validará cliente, dirección, precios y stock antes de crearla.',
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Crear orden',
            cancelButtonText: 'Cancelar'
        });
        if (!confirmation.isConfirmed) return;
        this.loading = true;
        this.integrationService.exportSale(sourceId, sale.id).subscribe({
            next: (link) => {
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Orden creada', `ElegantHome: ${link.external_number || link.external_order_id}`, 'success');
            },
            error: (err) => {
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('No se pudo crear', err?.error?.detail || 'ElegantHome rechazó la orden.', 'error');
            }
        });
    }

    loadSales(resetPage = true) {
        if (resetPage) this.pageIndex = 0;
        const requestId = ++this.salesRequestId;
        this.loadError = null;
        this.loading = true;
        this.saleService.getSales(this.filterStatus, undefined, {
            storefrontId: this.filterStorefrontId || undefined,
            onlineOnly: this.onlineOnly,
            paymentStatus: this.filterPaymentStatus || undefined,
            paymentProvider: this.filterPaymentProvider || undefined,
            search: this.searchQuery.trim() || undefined,
            actionableOnly: this.pendingOnly,
            branchId: this.filterBranchId || undefined
        }, this.pageIndex * this.pageSize, this.pageSize + 1, true).subscribe({
            next: (data) => {
                if (requestId !== this.salesRequestId) return;
                this.hasNextPage = data.length > this.pageSize;
                this.sales = data.slice(0, this.pageSize);
                this.loading = false;
                this.cdr.detectChanges(); // Force UI update
            },
            error: (e) => {
                if (requestId !== this.salesRequestId) return;
                console.error(e);
                this.loadError = e?.error?.detail || 'No se pudieron cargar los pedidos. Intenta de nuevo.';
                this.loading = false;
                this.cdr.detectChanges();
            }
        });
    }

    previousPage(): void {
        if (this.pageIndex === 0 || this.loading) return;
        this.pageIndex -= 1;
        this.loadSales(false);
    }

    nextPage(): void {
        if (!this.hasNextPage || this.loading) return;
        this.pageIndex += 1;
        this.loadSales(false);
    }

    getStatusClass(status: string): string {
        switch (status) {
            case 'QUOTE': return 'badge bg-secondary';
            case 'DRAFT': return 'badge bg-light text-dark';
            case 'CONFIRMED': return 'badge bg-warning text-dark';
            case 'PICKING': return 'badge bg-info text-dark';
            case 'PACKING': return 'badge bg-info text-white';
            case 'DISPATCHED': return 'badge bg-primary text-white';
            case 'DELIVERED': return 'badge bg-success';
            case 'COMPLETED': return 'badge bg-success';
            case 'CANCELLED': return 'badge bg-danger';
            default: return 'badge bg-secondary';
        }
    }

    getStatusLabel(status: string): string {
        switch (status) {
            case 'QUOTE': return 'Cotización';
            case 'DRAFT': return 'Borrador';
            case 'CONFIRMED': return 'Confirmada';
            case 'PICKING': return 'En Picking';
            case 'PACKING': return 'Empacando';
            case 'DISPATCHED': return 'Despachada';
            case 'DELIVERED': return 'Entregada';
            case 'COMPLETED': return 'Completada';
            case 'CANCELLED': return 'Cancelada';
            default: return status;
        }
    }

    getPaymentStatusClass(status?: string): string {
        switch ((status || '').toLowerCase()) {
            case 'approved':
            case 'approved_partial': return 'badge bg-success';
            case 'pending':
            case 'shipping_quote_required': return 'badge bg-warning text-dark';
            case 'declined':
            case 'rejected':
            case 'cancelled':
            case 'expired':
            case 'approved_stock_unavailable': return 'badge bg-danger';
            default: return 'badge bg-secondary';
        }
    }

    getPaymentStatusLabel(status?: string): string {
        switch ((status || '').toLowerCase()) {
            case 'approved': return 'Aprobado';
            case 'approved_partial': return 'Aprobado parcial';
            case 'pending': return 'Pendiente';
            case 'shipping_quote_required': return 'Pendiente de envío';
            case 'declined': return 'Rechazado';
            case 'rejected': return 'Rechazado';
            case 'cancelled': return 'Cancelado';
            case 'expired': return 'Vencido';
            case 'approved_stock_unavailable': return 'Aprobado sin stock';
            default: return status || 'No aplica';
        }
    }

    getPaymentProviderLabel(provider?: string): string {
        switch ((provider || '').toLowerCase()) {
            case 'wompi': return 'Wompi';
            case 'payu': return 'PayU';
            case 'mercadopago': return 'Mercado Pago';
            case 'addi': return 'Addi';
            case 'sistecredito': return 'Sistecrédito';
            case 'manual_transfer': return 'Transferencia manual';
            case 'cod': return 'Contraentrega';
            case 'whatsapp': return 'WhatsApp';
            default: return provider || '—';
        }
    }

    getSaleCustomerName(sale: Sale): string {
        return sale.storefront_customer_name || sale.client?.name || 'Cliente ocasional';
    }

    get emptyStateMessage(): string {
        return this.canCreateSales
            ? 'Crea una cotización o pedido para iniciar tu operación comercial.'
            : 'No hay pedidos que coincidan con los filtros actuales.';
    }

    isOnlineSale(sale: Sale): boolean {
        return Boolean(sale.storefront_id || sale.storefront_customer_email || sale.origin_channel === 'STOREFRONT');
    }

    deleteSale(id: string) {
        Swal.fire({
            title: '¿Eliminar esta venta?',
            focusCancel: true, reverseButtons: true,
            text: 'Esta acción no se puede deshacer. Solo se pueden eliminar borradores o canceladas.',
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Sí, eliminar',
            cancelButtonText: 'Cancelar'
        }).then((result) => {
            if (result.isConfirmed) {
                this.loading = true;
                this.saleService.deleteSale(id).subscribe({
                    next: () => {
                        this.loading = false;
                        if (this.sales.length === 1 && this.pageIndex > 0) this.pageIndex -= 1;
                        this.loadSales(false);
                        Swal.fire('Eliminado', 'La venta ha sido eliminada.', 'success');
                    },
                    error: (err) => {
                        this.loading = false;
                        this.cdr.detectChanges();
                        Swal.fire('Error', 'No se pudo eliminar: ' + (err.error?.detail || err.message), 'error');
                    }
                });
            }
        });
    }

    downloadPdf(id: string, type: string) {
        this.loading = true;
        this.saleService.downloadPdf(id, type).subscribe({
            next: (blob) => {
                const url = window.URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${type}_${id.substring(0, 8)}.pdf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                window.URL.revokeObjectURL(url);
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: (err) => {
                console.error('Download error:', err);
                this.loading = false;
                this.cdr.detectChanges();
                Swal.fire('Error', 'Error al descargar el PDF. Verifique el estado de la venta.', 'error');
            }
        });
    }

    exportData(format: 'excel' | 'csv') {
        const params: Record<string, string> = {};
        if (this.filterStatus) params['status'] = this.filterStatus;
        if (this.filterStorefrontId) params['storefront_id'] = this.filterStorefrontId;
        if (this.onlineOnly) params['online_only'] = 'true';
        if (this.filterPaymentStatus) params['payment_status'] = this.filterPaymentStatus;
        if (this.filterPaymentProvider) params['payment_provider'] = this.filterPaymentProvider;
        if (this.filterBranchId) params['branch_id'] = this.filterBranchId;
        if (this.pendingOnly) params['actionable_only'] = 'true';
        if (this.searchQuery.trim()) params['search'] = this.searchQuery.trim();
        this.exportService.download('/sales/export', format, params);
    }
}
