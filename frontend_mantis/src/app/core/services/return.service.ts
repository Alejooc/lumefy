import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from './api.service';

export interface ReturnItem {
    id?: string;
    sale_item_id: string;
    product_id: string;
    quantity_returned: number;
    unit_price: number;
    subtotal: number;
    product?: { name: string; sku: string };
}

export interface ReturnOrder {
    id: string;
    sale_id: string;
    created_by: string;
    return_type: 'PARTIAL' | 'TOTAL';
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
    reason?: string;
    total_refund: number;
    notes?: string;
    refund_status: 'NOT_REQUIRED' | 'PENDING' | 'REFUNDED' | string;
    refund_method?: string;
    refund_reference?: string;
    refund_processed_at?: string;
    refund_processed_by?: string;
    created_at: string;
    approved_at?: string;
    items: ReturnItem[];
    creator?: { full_name: string };
    approver?: { full_name: string };
}

export interface ReturnItemCreate {
    sale_item_id: string;
    quantity: number;
}

export interface ReturnOrderCreate {
    sale_id: string;
    reason: string;
    notes?: string;
    items: ReturnItemCreate[];
}

@Injectable({
    providedIn: 'root'
})
export class ReturnService {
    private api = inject(ApiService);
    private basePath = '/returns';

    getReturns(saleId?: string, status?: string, suppressError = false, paging?: { search: string; skip: number; limit: number }): Observable<ReturnOrder[]> {
        const params: Record<string, string> = {};
        if (saleId) params['sale_id'] = saleId;
        if (status) params['status'] = status;
        if (paging) {
            params['search'] = paging.search;
            params['skip'] = String(paging.skip);
            params['limit'] = String(paging.limit);
        }
        return this.api.get<ReturnOrder[]>(this.basePath, params, suppressError);
    }

    getReturn(id: string): Observable<ReturnOrder> {
        return this.api.get<ReturnOrder>(`${this.basePath}/${id}`);
    }

    createReturn(data: ReturnOrderCreate, key?: string): Observable<ReturnOrder> {
        return this.api.post<ReturnOrder>(this.basePath, data, key);
    }

    approveReturn(id: string, suppressError = false): Observable<ReturnOrder> {
        return this.api.post<ReturnOrder>(`${this.basePath}/${id}/approve`, {}, undefined, suppressError);
    }

    rejectReturn(id: string, suppressError = false): Observable<ReturnOrder> {
        return this.api.post<ReturnOrder>(`${this.basePath}/${id}/reject`, {}, undefined, suppressError);
    }

    registerManualRefund(id: string, reference: string, notes?: string): Observable<ReturnOrder> {
        return this.api.post<ReturnOrder>(`${this.basePath}/${id}/refund`, {
            method: 'MANUAL',
            reference,
            notes
        });
    }
}
