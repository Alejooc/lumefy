import { PanelTableDirective } from '../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../theme/shared/components/panel-header.component';
import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiService } from '../../core/services/api.service';
import { InventoryWarehouse } from '../inventory/inventory.service';
import { Branch, BranchService } from '../../core/services/branch.service';
import { ManufacturingOrder, ManufacturingService, Bom } from '../../core/services/manufacturing.service';
import { Product, ProductService } from '../../core/services/product.service';
import { CardComponent } from '../../theme/shared/components/card/card.component';
import { SweetAlertService } from '../../theme/shared/services/sweet-alert.service';
import { RequestFeedbackComponent } from '../../theme/shared/components/request-feedback/request-feedback.component';
import { finalize, forkJoin, Observable } from 'rxjs';
import { HttpParams } from '@angular/common/http';
import { InventoryItem } from '../inventory/inventory.service';

type ManufacturingAvailability = { key: string; productId: string; variantId: string | null; name: string;
  sku: string; required: number; available: number; missing: number; };

@Component({ selector: 'app-manufacturing', standalone: true, imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, FormsModule, CardComponent, RequestFeedbackComponent], templateUrl: './manufacturing.component.html', styleUrls: ['./manufacturing.component.scss'] })
export class ManufacturingComponent implements OnInit {
  private api = inject(ApiService);
  warehouses: InventoryWarehouse[] = [];
  warehousesLoading = false;
  warehousesError = false;
  private manufacturing = inject(ManufacturingService); private productsApi = inject(ProductService); private branchesApi = inject(BranchService); private swal = inject(SweetAlertService);
  products: Product[]=[]; branches: Branch[]=[]; boms: Bom[]=[]; orders: ManufacturingOrder[]=[];
  loading = { products: true, branches: true, boms: true, orders: true };
  loadErrors: Partial<Record<'products' | 'branches' | 'boms' | 'orders', string>> = {};
  loaded = { products: false, branches: false, boms: false, orders: false };
  savingBom = false;
  savingOrder = false;
  orderSearch = '';
  private appliedOrderSearch = '';
  orderPage = 0;
  readonly orderPageSize = 25;
  hasNextOrders = false;
  private orderRequest = 0;
  pendingOrderActions = new Set<string>();
  availabilityRows: ManufacturingAvailability[] = [];
  availabilityLoading = false;
  availabilityError = '';
  private availabilityRequest = 0;
  bom = { product_id: '', variant_id: '', quantity: 1, lines: [{ component_id: '', variant_id: '', quantity: 1 }] };
  order = { bom_id: '', branch_id: '', warehouse_id: '', quantity: 1 };
  ngOnInit(): void { this.load(); }
  load(): void { this.loadProducts(); this.loadBranches(); this.loadBoms(); this.loadOrders(); this.loadWarehouses(); }
  get branchWarehouses(): InventoryWarehouse[] { return this.warehouses.filter(w => w.branch_id === this.order.branch_id); }
  get needsWarehouseSelection(): boolean { return this.branchWarehouses.length > 1 && !this.order.warehouse_id; }
  get validOrderQuantity(): boolean { return Number.isFinite(Number(this.order.quantity)) && Number(this.order.quantity) > 0; }
  get hasAvailabilityShortage(): boolean { return this.availabilityRows.some(item => item.missing > 0); }
  selectBranch(id: string): void { this.order.branch_id = id; this.order.warehouse_id = ''; this.refreshAvailability(); }
  loadWarehouses(): void {
    this.warehousesLoading = true; this.warehousesError = false;
    this.api.get<InventoryWarehouse[]>('/warehouses/').subscribe({
      next: data => { this.warehouses = data; this.warehousesLoading = false; },
      error: () => { this.warehousesLoading = false; this.warehousesError = true; }
    });
  }
  loadProducts(): void { this.loading.products = true; delete this.loadErrors.products; this.productsApi.getProducts().subscribe({ next: data => { this.products = data; this.loaded.products = true; this.loading.products = false; }, error: () => this.failLoad('products', 'No se pudieron cargar los productos.') }); }
  loadBranches(): void { this.loading.branches = true; delete this.loadErrors.branches; this.branchesApi.getBranches().subscribe({ next: data => { this.branches = data; this.loaded.branches = true; this.loading.branches = false; }, error: () => this.failLoad('branches', 'No se pudieron cargar las sucursales.') }); }
  loadBoms(): void { this.loading.boms = true; delete this.loadErrors.boms; this.manufacturing.listBoms().subscribe({ next: data => { this.boms = data; this.loaded.boms = true; this.loading.boms = false; }, error: () => this.failLoad('boms', 'No se pudieron cargar las listas de materiales.') }); }
  loadOrders(): void {
    const request = ++this.orderRequest;
    this.loading.orders = true; delete this.loadErrors.orders;
    this.manufacturing.listOrders(this.appliedOrderSearch, this.orderPage * this.orderPageSize, this.orderPageSize + 1).subscribe({
      next: data => {
        if (request !== this.orderRequest) return;
        this.orders = data.slice(0, this.orderPageSize); this.hasNextOrders = data.length > this.orderPageSize;
        this.loaded.orders = true; this.loading.orders = false;
      },
      error: () => { if (request === this.orderRequest) this.failLoad('orders', 'No se pudieron cargar las órdenes de fabricación.'); }
    });
  }
  searchOrders(): void { this.appliedOrderSearch = this.orderSearch.trim(); this.orderPage = 0; this.loadOrders(); }
  changeOrderPage(delta: number): void {
    if (this.loading.orders || this.orderPage + delta < 0 || (delta > 0 && !this.hasNextOrders)) return;
    this.orderPage += delta; this.loadOrders();
  }
  private failLoad(resource: 'products' | 'branches' | 'boms' | 'orders', message: string): void {
    this.loading[resource] = false;
    this.loaded[resource] = false;
    this.loadErrors[resource] = message;
  }
  variants(productId: string) { return this.products.find(p => p.id === productId)?.variants || []; }
  selectFinishedProduct(id: string): void { this.bom.product_id = id; this.bom.variant_id = ''; }
  selectComponent(index: number, id: string): void { this.bom.lines[index].component_id = id; this.bom.lines[index].variant_id = ''; }
  get validBom(): boolean {
    return !!this.bom.product_id && Number.isFinite(Number(this.bom.quantity)) && Number(this.bom.quantity) > 0
      && (!this.variants(this.bom.product_id).length || !!this.bom.variant_id)
      && this.bom.lines.every(line => !!line.component_id && Number.isFinite(Number(line.quantity)) && Number(line.quantity) > 0
        && (!this.variants(line.component_id).length || !!line.variant_id));
  }
  addLine(): void { this.bom.lines.push({component_id:'',variant_id:'',quantity:1}); }
  removeLine(index:number): void { if(this.bom.lines.length>1)this.bom.lines.splice(index,1); }
  createBom(): void {
    if (!this.validBom || this.savingBom) return;
    this.savingBom = true;
    this.manufacturing.createBom({ ...this.bom, variant_id: this.bom.variant_id || null,
      lines: this.bom.lines.map(line => ({ ...line, variant_id: line.variant_id || null })) })
      .pipe(finalize(() => this.savingBom = false))
      .subscribe({ next: bom => { this.boms.unshift(bom); this.bom={product_id:'',variant_id:'',quantity:1,lines:[{component_id:'',variant_id:'',quantity:1}]}; this.swal.success('Lista de materiales creada'); },
        error: error => this.swal.error('Error', error?.error?.detail || 'No se pudo crear la lista de materiales.') });
  }
  createOrder(): void {
    if (!this.order.bom_id || !this.order.branch_id || !Number.isFinite(Number(this.order.quantity)) || Number(this.order.quantity) <= 0 || this.savingOrder) return;
    this.savingOrder = true;
    this.manufacturing.createOrder({ ...this.order, warehouse_id: this.order.warehouse_id || null })
      .pipe(finalize(() => this.savingOrder = false))
      .subscribe({ next: () => { this.orderPage = 0; this.orderSearch = ''; this.appliedOrderSearch = ''; this.loadOrders(); this.swal.success('Orden de fabricación creada'); },
        error: error => this.swal.error('Error', error?.error?.detail || 'No se pudo crear la orden.') });
  }
  isPending(orderId: string): boolean { return this.pendingOrderActions.has(orderId); }
  statusLabel(status: ManufacturingOrder['status']): string {
    return ({ DRAFT: 'Borrador', CONFIRMED: 'Confirmada', DONE: 'Completada', CANCELLED: 'Cancelada' })[status];
  }
  private transition(order: ManufacturingOrder, request: ReturnType<ManufacturingService['confirmOrder']>, success: string, errorTitle: string, fallback: string): void {
    if (this.isPending(order.id)) return;
    this.pendingOrderActions.add(order.id);
    request.pipe(finalize(() => this.pendingOrderActions.delete(order.id))).subscribe({
      next: updated => { Object.assign(order, updated); this.swal.success(success); },
      error: error => this.swal.error(errorTitle, error?.error?.detail || fallback)
    });
  }
  complete(order:ManufacturingOrder): void { if (this.isPending(order.id)) return; this.transition(order, this.manufacturing.completeOrder(order.id), 'Producción completada', 'No se pudo completar', 'Revisa los componentes disponibles.'); }
  confirm(order:ManufacturingOrder): void { if (this.isPending(order.id)) return; this.transition(order, this.manufacturing.confirmOrder(order.id), 'Componentes reservados', 'No se pudo confirmar', 'Revisa el inventario.'); }
  cancel(order:ManufacturingOrder): void { if (this.isPending(order.id)) return; this.transition(order, this.manufacturing.cancelOrder(order.id), 'Orden cancelada', 'No se pudo cancelar', 'Revisa el inventario reservado.'); }
  productName(id:string):string { return this.products.find(x=>x.id===id)?.name||id; }
  bomName(bom: Bom): string {
    const variant = this.variants(bom.product_id).find(item => item.id === bom.variant_id);
    return this.productName(bom.product_id) + (variant ? ' · ' + variant.name : '');
  }
  warehouseName(id?: string | null): string {
    return id ? this.warehouses.find(item => item.id === id)?.name || 'Bodega no encontrada' : 'Sin bodega explícita';
  }
  orderProductName(order: ManufacturingOrder): string {
    const bom = this.boms.find(item => item.id === order.bom_id);
    return bom ? this.bomName(bom) : 'BOM no encontrada';
  }
  branchName(branchId: string): string { return this.branches.find(item => item.id === branchId)?.name || 'Sucursal no encontrada'; }

  sku(id: string, variantId?: string | null): string {
    const product = this.products.find(item => item.id === id);
    const variant = product?.variants?.find(item => item.id === variantId);
    return variant?.sku || product?.sku || 'Sin SKU';
  }

  refreshAvailability(): void {
    const requestId = ++this.availabilityRequest;
    this.availabilityRows = [];
    this.availabilityError = '';
    const bom = this.boms.find(item => item.id === this.order.bom_id);
    const outputQuantity = Number(this.order.quantity);
    if (!bom || !this.order.branch_id || !Number.isFinite(outputQuantity) || outputQuantity <= 0) {
      this.availabilityLoading = false;
      return;
    }
    const grouped = new Map<string, ManufacturingAvailability>();
    for (const line of bom.lines) {
      const key = line.component_id + ':' + (line.variant_id || '');
      const required = Number(line.quantity) * outputQuantity / Number(bom.quantity);
      const current = grouped.get(key);
      if (current) current.required += required;
      else grouped.set(key, { key, productId: line.component_id, variantId: line.variant_id || null,
        name: this.productName(line.component_id), sku: this.sku(line.component_id, line.variant_id),
        required, available: 0, missing: 0 });
    }
    const rows = [...grouped.values()];
    if (!rows.length) { this.availabilityLoading = false; return; }
    this.availabilityLoading = true;
    const requests: Observable<InventoryItem[]>[] = rows.map(row => {
      let params = new HttpParams().set('branch_id', this.order.branch_id).set('product_id', row.productId);
      if (row.variantId) params = params.set('variant_id', row.variantId);
      if (this.order.warehouse_id) params = params.set('warehouse_id', this.order.warehouse_id);
      return this.api.get<InventoryItem[]>('/inventory', params, true);
    });
    forkJoin(requests).subscribe({
      next: results => {
        if (requestId !== this.availabilityRequest) return;
        this.availabilityRows = rows.map((row, index) => {
          const available = results[index].filter(item => row.variantId
            ? item.variant_id === row.variantId : !item.variant_id)
            .reduce((sum, item) => sum + Math.max(0, item.quantity - item.reserved_quantity), 0);
          return { ...row, available, missing: Math.max(0, row.required - available) };
        });
        this.availabilityLoading = false;
      },
      error: () => {
        if (requestId !== this.availabilityRequest) return;
        this.availabilityLoading = false;
        this.availabilityError = 'No se pudo consultar la disponibilidad. Reintenta antes de confirmar la reserva.';
      }
    });
  }
}
