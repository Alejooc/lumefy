import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface SaleItem {
    id?: string;
    product_id: string;
    variant_id?: string | null;
    variant?: { name: string; sku?: string };
    quantity: number;
    quantity_picked?: number; // Added for logistics
    price: number;
    discount: number;
    total?: number;
    product?: { name: string; sku: string; product_type?: string };
}

export interface Payment {
    method: string;
    amount: number;
    reference?: string;
}

export interface SaleTimelineEvent {
    id: string;
    event_type: string;
    title: string;
    description?: string;
    status: 'info' | 'pending' | 'success' | 'warning' | string;
    provider?: string;
    reference?: string;
    metadata?: Record<string, unknown>;
    actor_type?: string;
    created_at: string;
}

export interface SaleInventoryAvailability {
    branch_id: string;
    warehouse_id?: string | null;
    warehouse_name?: string | null;
    product_id: string;
    variant_id?: string | null;
    track_inventory: boolean;
    available_quantity?: number | null;
    state: 'AVAILABLE' | 'NOT_TRACKED' | 'NO_WAREHOUSE' | string;
}

export interface SalePricePreviewItem { product_id: string; variant_id?: string | null; price: number; }

export interface StorefrontShippingQuoteResult {
    sale_id: string;
    shipping: number;
    tax: number;
    total: number;
    currency: string;
    payment_status: string;
    resume_expires_at: string;
    resume_url: string;
    notification_attempted: boolean;
}

export interface Sale {
    id: string;
    origin_channel?: string | null;
    integration_source_id?: string | null;
    storefront_id?: string | null;
    storefront_name?: string | null;
    storefront_customer_name?: string | null;
    storefront_customer_email?: string | null;
    branch_id: string;
    client_id?: string;
    user_id: string;
    status: 'QUOTE' | 'DRAFT' | 'CONFIRMED' | 'PICKING' | 'PACKING' | 'DISPATCHED' | 'DELIVERED' | 'COMPLETED' | 'CANCELLED';
    subtotal: number;
    tax: number;
    discount: number;
    shipping_cost: number;
    total: number;
    payment_provider?: string;
    payment_status?: string;
    payment_pending_until?: string | null;
    payment_method?: string;
    valid_until?: string;
    shipping_address?: string;
    shipping_city?: string;
    shipping_state?: string;
    shipping_country?: string;
    shipping_postal_code?: string;
    shipping_method_name?: string;
    shipping_rule_name?: string;
    shipping_weight?: number;
    shipping_quote_required?: boolean;
    notes?: string;
    created_at: string;
    updated_at?: string;
    delivered_at?: string;
    delivery_notes?: string;
    delivery_evidence_url?: string;
    completed_at?: string;
    items?: SaleItem[];
    payments?: Payment[];
    client?: { name: string; email: string; address?: string; phone?: string };
    user?: { full_name: string };
    branch?: { name: string };
}

export interface SalePayload {
    branch_id: string;
    client_id?: string;
    status?: Sale['status'];
    subtotal: number;
    tax: number;
    discount: number;
    shipping_cost: number;
    total: number;
    payment_method?: string;
    valid_until?: string;
    shipping_address?: string;
    notes?: string;
    items?: SaleItem[];
    payments?: Payment[];
    expected_updated_at?: string;
}

@Injectable({
    providedIn: 'root'
})
export class SaleService {
    private http = inject(HttpClient);

    private apiUrl = `${environment.apiUrl}/sales`;

    getSales(
        status?: string,
        clientId?: string,
        filters?: {
            storefrontId?: string;
            onlineOnly?: boolean;
            paymentStatus?: string;
            paymentProvider?: string;
            search?: string;
            branchId?: string;
            actionableOnly?: boolean;
        },
        skip = 0,
        limit = 100,
        suppressError = false
    ): Observable<Sale[]> {
        const params: Record<string, string> = { skip: String(skip), limit: String(limit) };
        if (status) params['status'] = status;
        if (clientId) params['client_id'] = clientId;
        if (filters?.storefrontId) params['storefront_id'] = filters.storefrontId;
        if (filters?.onlineOnly) params['online_only'] = 'true';
        if (filters?.paymentStatus) params['payment_status'] = filters.paymentStatus;
        if (filters?.paymentProvider) params['payment_provider'] = filters.paymentProvider;
        if (filters?.search?.trim()) params['search'] = filters.search.trim();
        if (filters?.branchId) params['branch_id'] = filters.branchId;
        if (filters?.actionableOnly) params['actionable_only'] = 'true';
        const headers = suppressError ? { 'X-Suppress-Error': 'true' } : undefined;
        return this.http.get<Sale[]>(this.apiUrl, { params, headers });
    }

    getSale(id: string): Observable<Sale> {
        return this.http.get<Sale>(`${this.apiUrl}/${id}`);
    }

    getTimeline(id: string): Observable<SaleTimelineEvent[]> {
        return this.http.get<SaleTimelineEvent[]>(`${this.apiUrl}/${id}/timeline`);
    }

    getAvailability(branchId: string, productId: string): Observable<SaleInventoryAvailability[]> {
        return this.http.get<SaleInventoryAvailability[]>(`${this.apiUrl}/availability`, {
            params: { branch_id: branchId, product_id: productId }
        });
    }

    previewPrices(clientId: string | null, items: Array<{ product_id: string; variant_id?: string | null; quantity: number; price: number }>): Observable<{ price_list_id?: string | null; items: SalePricePreviewItem[] }> {
        return this.http.post<{ price_list_id?: string | null; items: SalePricePreviewItem[] }>(
            `${this.apiUrl}/price-preview`, { client_id: clientId, items },
            { headers: new HttpHeaders({ 'X-Suppress-Error': 'true' }) }
        );
    }

    quoteStorefrontShipping(id: string, payload: { shipping_amount: number; note: string }): Observable<StorefrontShippingQuoteResult> {
        return this.http.post<StorefrontShippingQuoteResult>(
            `${environment.apiUrl}/storefront/operations/orders/${encodeURIComponent(id)}/shipping-quote`,
            payload
        );
    }

    createSale(saleData: SalePayload, idempotencyKey?: string): Observable<Sale> {
        return this.http.post<Sale>(this.apiUrl, saleData, {
            headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined
        });
    }

    updateSale(id: string, saleData: Partial<SalePayload>): Observable<Sale> {
        return this.http.put<Sale>(`${this.apiUrl}/${id}`, saleData);
    }

    updateStatus(id: string, status: string): Observable<Sale> {
        return this.http.put<Sale>(`${this.apiUrl}/${id}/status`, {}, { params: { status } });
    }
    deleteSale(id: string): Observable<Sale> {
        return this.http.delete<Sale>(`${this.apiUrl}/${id}`);
    }

    downloadPdf(id: string, type: string): Observable<Blob> {
        return this.http.get(`${this.apiUrl}/${id}/pdf/${type}`, { responseType: 'blob' });
    }

    confirmDelivery(id: string, data: { notes?: string; evidence_url?: string }): Observable<Sale> {
        return this.http.post<Sale>(`${this.apiUrl}/${id}/deliver`, data);
    }

    completeSale(id: string): Observable<Sale> {
        return this.http.post<Sale>(`${this.apiUrl}/${id}/complete`, {});
    }
}
