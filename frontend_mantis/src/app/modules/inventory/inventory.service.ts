import { Injectable, inject } from '@angular/core';
import { ApiService } from '../../core/services/api.service';
import { Observable } from 'rxjs';
import { HttpParams } from '@angular/common/http';
import { Branch } from 'src/app/core/services/branch.service';

export interface InventoryProduct {
    id: string;
    name: string;
    sku?: string;
    variants?: InventoryVariant[];
}

export interface InventoryWarehouse {
    id: string;
    branch_id: string;
    name: string;
    code: string;
    is_default: boolean;
}

export interface InventoryVariant {
    id: string;
    name: string;
    sku?: string;
    attributes?: Record<string, unknown>;
}

export interface InventoryItem {
    id: string;
    product_id: string;
    variant_id?: string;
    branch_id: string;
    warehouse_id?: string | null;
    quantity: number;
    reserved_quantity: number;
    average_cost: number;
    location?: string;
    batch_number?: string;
    expiry_date?: string;
    product?: InventoryProduct;
    variant?: InventoryVariant;
    branch?: Branch;
    warehouse?: InventoryWarehouse | null;
}

export interface InventoryMovement {
    id?: string;
    product_id: string;
    variant_id?: string;
    branch_id: string;
    type: 'IN' | 'OUT' | 'ADJ' | 'TRF' | 'RESERVE' | 'RELEASE';
    quantity: number;
    unit_cost?: number;
    reason?: string;
    reference_id?: string;
    created_at?: string;
    user?: { id: string; full_name?: string; email?: string };
    previous_stock?: number;
    new_stock?: number;
}

export interface StockTakeItem {
    id: string;
    product_id: string;
    variant_id?: string;
    system_qty: number;
    counted_qty: number | null;
    difference: number;
    product?: InventoryProduct;
    variant?: InventoryVariant;
}

export interface StockTake {
    id: string;
    branch_id: string;
    warehouse_id?: string | null;
    warehouse?: InventoryWarehouse | null;
    status: 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
    created_at: string;
    notes?: string;
    item_count?: number;
    branch?: Branch;
    items: StockTakeItem[];
}

export interface ReplenishmentSuggestion {
    product_id: string;
    product_name: string;
    sku?: string;
    branch_id: string;
    branch_name: string;
    current_quantity: number;
    minimum_quantity: number;
    suggested_quantity: number;
}

export interface InventoryValuation {
    branches: Array<{ branch_id: string; branch_name: string; stock_quantity: number; inventory_value: number }>;
    total_value: number;
}

export interface InventoryLot {
    id: string;
    product_id: string;
    product_name: string;
    branch_id: string;
    branch_name: string;
    lot_number?: string;
    serial_number?: string;
    quantity: number;
    expiry_date?: string;
    unit_cost: number;
    source_reference?: string;
}

export interface InventoryTransferLine {
    id: string;
    product_id: string;
    variant_id?: string | null;
    quantity: number;
    received_quantity: number;
    unit_cost: number;
    product_name?: string | null;
    variant_name?: string | null;
}

export interface InventoryTransfer {
    id: string;
    code: string;
    source_branch_id: string;
    source_warehouse_id: string;
    destination_branch_id: string;
    destination_warehouse_id: string;
    source_branch_name?: string | null;
    source_warehouse_name?: string | null;
    destination_branch_name?: string | null;
    destination_warehouse_name?: string | null;
    status: 'draft' | 'in_transit' | 'partially_received' | 'received' | 'cancelled';
    notes?: string;
    lines: InventoryTransferLine[];
    created_at: string;
}

@Injectable({
    providedIn: 'root'
})
export class InventoryService {
    private api = inject(ApiService);


    getInventory(branchId?: string, productId?: string, warehouseId?: string, suppressError = false,
        search = '', skip?: number, limit?: number): Observable<InventoryItem[]> {
        let params = new HttpParams();
        if (branchId) params = params.set('branch_id', branchId);
        if (productId) params = params.set('product_id', productId);
        if (warehouseId) params = params.set('warehouse_id', warehouseId);
        if (search.trim()) params = params.set('search', search.trim());
        if (skip !== undefined) params = params.set('skip', skip);
        if (limit !== undefined) params = params.set('limit', limit);
        return this.api.get<InventoryItem[]>('/inventory', params, suppressError);
    }

    getMovements(productId?: string, branchId?: string, skip = 0, limit = 50, type?: InventoryMovement['type']): Observable<InventoryMovement[]> {
        let params = new HttpParams();
        if (branchId) params = params.set('branch_id', branchId);
        if (productId) params = params.set('product_id', productId);
        params = params.set('skip', skip).set('limit', limit);
        if (type) params = params.set('movement_type', type);
        return this.api.get<InventoryMovement[]>('/inventory/movements', params, true);
    }

    getReplenishmentSuggestions(branchId?: string, warehouseId?: string): Observable<ReplenishmentSuggestion[]> {
        let params = new HttpParams();
        if (branchId) params = params.set('branch_id', branchId);
        if (warehouseId) params = params.set('warehouse_id', warehouseId);
        return this.api.get<ReplenishmentSuggestion[]>('/inventory/replenishment', params);
    }

    getValuation(branchId?: string, warehouseId?: string): Observable<InventoryValuation> {
        let params = new HttpParams();
        if (branchId) params = params.set('branch_id', branchId);
        if (warehouseId) params = params.set('warehouse_id', warehouseId);
        return this.api.get<InventoryValuation>('/inventory/valuation', params);
    }

    getLots(branchId?: string, search = '', skip = 0, limit?: number): Observable<InventoryLot[]> {
        let params = new HttpParams();
        if (branchId) params = params.set('branch_id', branchId);
        if (search) params = params.set('search', search);
        if (limit !== undefined) params = params.set('skip', skip).set('limit', limit);
        return this.api.get<InventoryLot[]>('/inventory/lots', params, true);
    }

    createMovement(movement: InventoryMovement): Observable<InventoryMovement> {
        return this.api.post<InventoryMovement>('/inventory/movement', movement, undefined, true);
    }

    getTransfers(status?: InventoryTransfer['status'], search = '', skip = 0, limit?: number): Observable<InventoryTransfer[]> {
        let params = new HttpParams().set('skip', skip);
        if (status) params = params.set('status', status);
        if (search.trim()) params = params.set('search', search.trim());
        if (limit) params = params.set('limit', limit);
        return this.api.get<InventoryTransfer[]>('/inventory/transfers', params, true);
    }

    createTransfer(data: { source_branch_id: string; source_warehouse_id: string; destination_branch_id: string; destination_warehouse_id: string; notes?: string; lines: { product_id: string; variant_id?: string; quantity: number }[] }): Observable<InventoryTransfer> {
        return this.api.post<InventoryTransfer>('/inventory/transfers', data, undefined, true);
    }

    dispatchTransfer(id: string): Observable<InventoryTransfer> {
        return this.api.post<InventoryTransfer>(`/inventory/transfers/${id}/dispatch`, {}, undefined, true);
    }

    receiveTransfer(id: string, lines: { line_id: string; quantity: number }[]): Observable<InventoryTransfer> {
        return this.api.post<InventoryTransfer>(`/inventory/transfers/${id}/receive`, { lines }, undefined, true);
    }

    cancelTransfer(id: string): Observable<InventoryTransfer> {
        return this.api.post<InventoryTransfer>(`/inventory/transfers/${id}/cancel`, {}, undefined, true);
    }

    // Stock Take
    getStockTakes(search = '', status?: StockTake['status'], skip = 0, limit?: number): Observable<StockTake[]> {
        let params = new HttpParams().set('skip', skip);
        if (search.trim()) params = params.set('search', search.trim());
        if (status) params = params.set('status', status);
        if (limit) params = params.set('limit', limit);
        return this.api.get<StockTake[]>('/stock-take', params, true);
    }

    createStockTake(data: { branch_id: string; warehouse_id?: string; notes?: string }): Observable<StockTake> {
        return this.api.post<StockTake>('/stock-take', data, undefined, true);
    }

    getStockTake(id: string): Observable<StockTake> {
        return this.api.get<StockTake>(`/stock-take/${id}`, undefined, true);
    }

    updateStockTakeCounts(id: string, items: { id: string; counted_qty: number | null }[]): Observable<StockTake> {
        return this.api.put<StockTake>(`/stock-take/${id}/count`, { items }, true);
    }

    applyStockTake(id: string): Observable<StockTake> {
        return this.api.post<StockTake>(`/stock-take/${id}/apply`, {}, undefined, true);
    }

    cancelStockTake(id: string): Observable<StockTake> {
        return this.api.post<StockTake>(`/stock-take/${id}/cancel`, {}, undefined, true);
    }
}
