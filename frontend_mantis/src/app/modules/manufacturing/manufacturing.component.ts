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

@Component({ selector: 'app-manufacturing', standalone: true, imports: [CommonModule, FormsModule, CardComponent, RequestFeedbackComponent], templateUrl: './manufacturing.component.html' })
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
  bom = { product_id: '', variant_id: '', quantity: 1, lines: [{ component_id: '', variant_id: '', quantity: 1 }] };
  order = { bom_id: '', branch_id: '', warehouse_id: '', quantity: 1 };
  ngOnInit(): void { this.load(); }
  load(): void { this.loadProducts(); this.loadBranches(); this.loadBoms(); this.loadOrders(); this.loadWarehouses(); }
  get branchWarehouses(): InventoryWarehouse[] { return this.warehouses.filter(w => w.branch_id === this.order.branch_id); }
  selectBranch(id: string): void { this.order.branch_id = id; this.order.warehouse_id = ''; }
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
  loadOrders(): void { this.loading.orders = true; delete this.loadErrors.orders; this.manufacturing.listOrders().subscribe({ next: data => { this.orders = data; this.loaded.orders = true; this.loading.orders = false; }, error: () => this.failLoad('orders', 'No se pudieron cargar las órdenes de fabricación.') }); }
  private failLoad(resource: 'products' | 'branches' | 'boms' | 'orders', message: string): void {
    this.loading[resource] = false;
    this.loaded[resource] = false;
    this.loadErrors[resource] = message;
  }
  variants(productId: string) { return this.products.find(p => p.id === productId)?.variants || []; }
  selectFinishedProduct(id: string): void { this.bom.product_id = id; this.bom.variant_id = ''; }
  selectComponent(index: number, id: string): void { this.bom.lines[index].component_id = id; this.bom.lines[index].variant_id = ''; }
  get validBom(): boolean {
    return !!this.bom.product_id && (!this.variants(this.bom.product_id).length || !!this.bom.variant_id)
      && this.bom.lines.every(line => !!line.component_id && line.quantity > 0
        && (!this.variants(line.component_id).length || !!line.variant_id));
  }
  addLine(): void { this.bom.lines.push({component_id:'',variant_id:'',quantity:1}); }
  removeLine(index:number): void { if(this.bom.lines.length>1)this.bom.lines.splice(index,1); }
  createBom(): void { if(!this.validBom)return; this.manufacturing.createBom({ ...this.bom, variant_id: this.bom.variant_id || null,
      lines: this.bom.lines.map(line => ({ ...line, variant_id: line.variant_id || null })) }).subscribe({next:b=>{this.boms.unshift(b);this.bom={product_id:'',variant_id:'',quantity:1,lines:[{component_id:'',variant_id:'',quantity:1}]};this.swal.success('Lista de materiales creada');},error:e=>this.swal.error('Error',e?.error?.detail||'No se pudo crear la BOM.')}); }
  createOrder(): void { if(!this.order.bom_id||!this.order.branch_id||this.order.quantity<=0)return; this.manufacturing.createOrder({ ...this.order, warehouse_id: this.order.warehouse_id || null }).subscribe({next:o=>{this.orders.unshift(o);this.swal.success('Orden de fabricación creada');},error:e=>this.swal.error('Error',e?.error?.detail||'No se pudo crear la orden.')}); }
  complete(order:ManufacturingOrder): void { this.manufacturing.completeOrder(order.id).subscribe({next:updated=>{Object.assign(order,updated);this.swal.success('Producción completada');},error:e=>this.swal.error('No se pudo completar',e?.error?.detail||'Revisa los componentes disponibles.')}); }
  confirm(order:ManufacturingOrder): void { this.manufacturing.confirmOrder(order.id).subscribe({next:updated=>{Object.assign(order,updated);this.swal.success('Componentes reservados');},error:e=>this.swal.error('No se pudo confirmar',e?.error?.detail||'Revisa el inventario.')}); }
  cancel(order:ManufacturingOrder): void { this.manufacturing.cancelOrder(order.id).subscribe({next:updated=>{Object.assign(order,updated);this.swal.success('Orden cancelada');},error:e=>this.swal.error('No se pudo cancelar',e?.error?.detail||'')}); }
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
}
