import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface PurchaseOrderItem {
    id?: string;
    product_id: string;
    quantity: number;
    received_qty?: number;
    returned_qty?: number;
    unit_cost: number;
    subtotal?: number;
    product?: { name: string; sku: string; tracking_type?: 'NONE' | 'LOT' | 'SERIAL' };
    variant?: { name: string; sku?: string };
}

// Assuming Supplier and Branch interfaces might be defined elsewhere or need a basic definition
// If they are defined in other files, you would import them.
// For this change, we'll define them simply to ensure the code is syntactically correct.
export interface Supplier {
    id: string;
    name: string;
    // ... other supplier properties
}

export interface Branch {
    id: string;
    name: string;
    // ... other branch properties
}

export interface PurchaseOrder {
    id: string;
    supplier_id: string;
    branch_id: string;
    status: string;
    payment_method: string;
    total_amount: number;
    notes?: string;
    expected_date?: string;
    order_date?: string;
    reference_number?: string;
    created_at: string;
    items: PurchaseOrderItem[];
    supplier?: Supplier;
    branch?: Branch;
}

export interface PurchaseOrderCreate {
    supplier_id: string;
    branch_id: string;
    payment_method: string;
    notes?: string;
    expected_date?: string;
    order_date?: string;
    reference_number?: string;
    items: Array<{
        product_id: string;
        quantity: number;
        unit_cost: number;
    }>;
}

@Injectable({
    providedIn: 'root'
})
export class PurchaseService {
    private http = inject(HttpClient);

    private apiUrl = `${environment.apiUrl}/purchases`;

    getPurchases(status?: string, search?: string, skip = 0, limit = 100): Observable<PurchaseOrder[]> {
        const params: Record<string, string> = { skip: String(skip), limit: String(limit) };
        if (status) params['status'] = status;
        if (search?.trim()) params['search'] = search.trim();
        return this.http.get<PurchaseOrder[]>(this.apiUrl, { params, headers: { 'X-Suppress-Error': 'true' } });
    }

    getPurchase(id: string): Observable<PurchaseOrder> {
        return this.http.get<PurchaseOrder>(`${this.apiUrl}/${id}`);
    }

    createPurchase(purchase: PurchaseOrderCreate): Observable<PurchaseOrder> {
        return this.http.post<PurchaseOrder>(this.apiUrl, purchase);
    }

    updateStatus(id: string, status: string): Observable<PurchaseOrder> {
        return this.http.put<PurchaseOrder>(`${this.apiUrl}/${id}/status`, null, { params: { status } });
    }

    deletePurchase(id: string): Observable<{ ok: boolean; detail?: string }> {
        return this.http.delete<{ ok: boolean; detail?: string }>(`${this.apiUrl}/${id}`);
    }

    downloadPdf(id: string): Observable<Blob> {
        return this.http.get(`${this.apiUrl}/${id}/pdf/order`, { responseType: 'blob' });
    }

    receivePurchase(id: string, items: { item_id: string; qty_received: number; lot_number?: string; serial_numbers?: string[]; expiry_date?: string }[], key?: string): Observable<PurchaseOrder> {
        return this.http.post<PurchaseOrder>(`${this.apiUrl}/${id}/receive`, { items },
            { headers: key ? { 'Idempotency-Key': key } : {} });
    }

    returnPurchase(id: string, reason: string, items: { item_id: string; qty_returned: number; lot_number?: string; serial_numbers?: string[] }[], key: string): Observable<PurchaseOrder> {
        return this.http.post<PurchaseOrder>(`${this.apiUrl}/${id}/return`, { reason, items },
            { headers: { 'Idempotency-Key': key } });
    }
}
