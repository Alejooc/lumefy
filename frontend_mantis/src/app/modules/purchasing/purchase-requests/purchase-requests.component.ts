import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, OnDestroy, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import Swal from 'src/app/theme/shared/services/panel-alert';

import { Branch, BranchService } from '../../../core/services/branch.service';
import { Product, ProductService } from '../../../core/services/product.service';
import { ProcurementService, PurchaseRequest } from '../../../core/services/procurement.service';
import { Supplier, SupplierService } from '../../../core/services/supplier.service';
import { PermissionService } from '../../../core/services/permission.service';

@Component({
  selector: 'app-purchase-requests',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent, CommonModule, FormsModule],
  templateUrl: './purchase-requests.component.html'
})
export class PurchaseRequestsComponent implements OnInit, OnDestroy {
  requests: PurchaseRequest[] = [];
  branches: Branch[] = [];
  products: Product[] = [];
  suppliers: Supplier[] = [];
  loading = false;
  query = '';
  status = '';
  page = 0;
  readonly pageSize = 25;
  hasNext = false;
  loadError = '';
  catalogError = '';
  private requestId = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private productRequest = 0;
  private supplierRequest = 0;
  private readonly productNames = new Map<string,string>();
  private readonly supplierNames = new Map<string,string>();
  showForm = false;
  quoteRequestId: string | null = null;
  quoteSupplierId = '';
  quoteReference = '';
  quoteCosts: Record<string, number> = {};
  form = { branch_id: '', priority: 'NORMAL', notes: '', items: [{ product_id: '', quantity: 1 }] };

  private readonly procurement = inject(ProcurementService);
  private readonly branchesService = inject(BranchService);
  private readonly productsService = inject(ProductService);
  private readonly suppliersService = inject(SupplierService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly permissions = inject(PermissionService);

  get canManageInventory(): boolean { return this.permissions.hasPermission('manage_inventory'); }

  ngOnInit(): void { this.load(); this.loadCatalogs(); }
  ngOnDestroy(): void { clearTimeout(this.timer); this.requestId++; this.productRequest++; this.supplierRequest++; }

  search(value: string): void {
    this.query = value; this.page = 0; this.requestId++;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.load(), 300);
  }
  changePage(page: number): void {
    if (this.loading || page < 0 || (page > this.page && !this.hasNext)) return;
    this.page = page; this.load();
  }
  filterStatus(): void { this.page = 0; this.load(); }

  load(): void {
    clearTimeout(this.timer);
    const request = ++this.requestId;
    this.loading = true;
    this.loadError = '';
    this.procurement.listRequests(this.query.trim(), this.status, this.page * this.pageSize, this.pageSize + 1).subscribe({
      next: requests => {
        if (request !== this.requestId) return;
        if (!requests.length && this.page > 0) { this.page--; this.load(); return; }
        this.hasNext = requests.length > this.pageSize;
        this.requests = requests.slice(0, this.pageSize);
        for (const item of requests) {
          for (const line of item.items) if (line.product) this.productNames.set(line.product_id, line.product.name);
          for (const quote of item.quotes) if (quote.supplier) this.supplierNames.set(quote.supplier_id, quote.supplier.name);
        }
        this.loading = false;
        this.cdr.detectChanges();
      }, error: () => {
        if (request !== this.requestId) return;
        this.loading = false; this.loadError = 'No se pudieron cargar las solicitudes.'; this.cdr.detectChanges();
      }
    });
  }

  loadCatalogs(): void {
    this.catalogError = '';
    this.branchesService.getBranches().subscribe({ next: branches => { this.branches = branches; }, error: () => { this.catalogError = 'No se pudieron cargar las sucursales.'; } });
    this.searchProducts(''); this.searchSuppliers('');
  }
  searchProducts(term: string): void {
    const request = ++this.productRequest;
    this.productsService.getProducts(term, 0, 100, true).subscribe({
      next: products => {
        if (request !== this.productRequest) return;
        const selected = this.products.filter(p => this.form.items.some(i => i.product_id === p.id));
        this.products = [...selected.filter(p => !products.some(n => n.id === p.id)), ...products.filter(p => p.purchase_ok !== false)];
        for (const p of this.products) this.productNames.set(p.id, p.name);
      }, error: () => { if (request === this.productRequest) this.catalogError = 'No se pudo cargar el catálogo.'; }
    });
  }
  searchSuppliers(term: string): void {
    const request = ++this.supplierRequest;
    this.suppliersService.getSuppliers(term).subscribe({
      next: suppliers => {
        if (request !== this.supplierRequest) return;
        const selected = this.suppliers.filter(s => s.id === this.quoteSupplierId);
        this.suppliers = [...selected.filter(s => !suppliers.some(n => n.id === s.id)), ...suppliers];
        for (const s of this.suppliers) this.supplierNames.set(s.id, s.name);
      }, error: () => { if (request === this.supplierRequest) this.catalogError = 'No se pudieron cargar los proveedores.'; }
    });
  }
  addLine(): void { if (this.canManageInventory) this.form.items.push({ product_id: '', quantity: 1 }); }
  removeLine(index: number): void { if (this.canManageInventory) this.form.items.splice(index, 1); }

  saveRequest(): void {
    if (!this.canManageInventory) return;
    const validItems = this.form.items.filter(item => item.product_id && item.quantity > 0);
    if (!this.form.branch_id || validItems.length !== this.form.items.length) {
      Swal.fire('Completa la solicitud', 'Selecciona sucursal, producto y cantidad en cada línea.', 'warning');
      return;
    }
    this.loading = true;
    this.procurement.createRequest({ ...this.form, items: validItems }).subscribe({
      next: () => {
        this.form = { branch_id: '', priority: 'NORMAL', notes: '', items: [{ product_id: '', quantity: 1 }] };
        this.showForm = false;
        this.load();
        Swal.fire('Solicitud creada', 'Envíala a aprobación para empezar a cotizar.', 'success');
      }, error: (error) => this.error(error)
    });
  }

  changeStatus(request: PurchaseRequest, status: 'SUBMITTED' | 'APPROVED' | 'CANCELLED'): void {
    if (!this.canManageInventory) return;
    Swal.fire({ title: '¿Actualizar solicitud?', text: 'Se cambiará el estado de la solicitud.',
      icon: 'question', showCancelButton: true, confirmButtonText: 'Confirmar', cancelButtonText: 'Cancelar' }).then(result => {
      if (!result.isConfirmed) return;
      this.loading = true;
      this.procurement.updateRequestStatus(request.id, status).subscribe({
        next: () => { this.load(); }, error: (error) => this.error(error)
      });
    });
  }

  beginQuote(request: PurchaseRequest): void {
    if (!this.canManageInventory) return;
    this.quoteRequestId = request.id;
    this.quoteSupplierId = '';
    this.quoteReference = '';
    this.quoteCosts = Object.fromEntries(request.items.map(item => [item.product_id, 0]));
  }

  saveQuote(request: PurchaseRequest): void {
    if (!this.canManageInventory) return;
    if (!this.quoteSupplierId || request.items.some(item => this.quoteCosts[item.product_id] === undefined || this.quoteCosts[item.product_id] < 0)) {
      Swal.fire('Completa la cotización', 'Selecciona proveedor e indica un costo válido para cada producto.', 'warning');
      return;
    }
    this.loading = true;
    this.procurement.createQuote(request.id, {
      supplier_id: this.quoteSupplierId,
      reference_number: this.quoteReference || undefined,
      items: request.items.map(item => ({ product_id: item.product_id, quantity: item.quantity, unit_cost: Number(this.quoteCosts[item.product_id]) }))
    }).subscribe({
      next: () => { this.quoteRequestId = null; this.load(); Swal.fire('Cotización registrada', 'Ya puedes compararla y elegir la mejor opción.', 'success'); },
      error: (error) => this.error(error)
    });
  }

  acceptQuote(quoteId: string): void {
    if (!this.canManageInventory) return;
    Swal.fire({ title: '¿Seleccionar esta cotización?', text: 'Se creará una orden de compra en borrador.', icon: 'question', showCancelButton: true, confirmButtonText: 'Crear orden' }).then(result => {
      if (!result.isConfirmed) return;
      this.loading = true;
      this.procurement.acceptQuote(quoteId).subscribe({
        next: ({ purchase_id }) => { this.load(); Swal.fire('Orden creada', `La orden ${purchase_id.slice(0, 8)} ya está lista para validación.`, 'success'); },
        error: (error) => this.error(error)
      });
    });
  }

  productName(productId: string): string { return this.productNames.get(productId) || productId; }
  supplierName(supplierId: string): string { return this.supplierNames.get(supplierId) || supplierId; }

  private error(error: unknown): void {
    this.loading = false;
    this.cdr.detectChanges();
    const response = error as { error?: { detail?: unknown } } | null;
    const detail = typeof response?.error?.detail === 'string' ? response.error.detail : undefined;
    Swal.fire('No se pudo completar la operación', detail || 'Intenta de nuevo.', 'error');
  }
}
