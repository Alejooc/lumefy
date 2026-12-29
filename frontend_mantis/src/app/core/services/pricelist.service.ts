import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ApiService } from './api.service';

export interface PriceListItem {
    id?: string;
    product_id: string;
    variant_id?: string | null;
    min_quantity: number;
    price: number;
    product?: { id: string; name: string; sku?: string };
}

export interface PriceList {
    id: string;
    name: string;
    type: 'SALE' | 'PURCHASE';
    currency: string;
    active: boolean;
    source_id?: string | null;
    pricing_mode: 'FIXED' | 'MARKUP_PERCENT' | 'MARKUP_AMOUNT';
    base_source: 'INTERNAL_PRICE' | 'INTERNAL_COST' | 'EXTERNAL_PRICE' | 'EXTERNAL_COST';
    adjustment_value: number;
    rounding_mode: 'NEAREST' | 'ENDING_900';
    rounding_step: number;
    min_margin_percent?: number | null;
    items?: PriceListItem[];
    source_rules?: PriceListSourceRule[];
}

export interface PriceListSourceRule {
    id?: string;
    pricelist_id?: string;
    source_id: string;
    pricing_mode: 'FIXED' | 'MARKUP_PERCENT' | 'MARKUP_AMOUNT';
    base_source: 'INTERNAL_PRICE' | 'INTERNAL_COST' | 'EXTERNAL_PRICE' | 'EXTERNAL_COST';
    adjustment_value: number;
    rounding_mode: 'NEAREST' | 'ENDING_900';
    rounding_step: number;
    min_margin_percent?: number | null;
}

export type PriceListSourceRulePayload = Omit<PriceListSourceRule, 'id' | 'pricelist_id'>;

export interface PriceListPayload {
    name: string;
    type: 'SALE' | 'PURCHASE';
    currency: string;
    active: boolean;
    source_id?: string | null;
    pricing_mode?: PriceList['pricing_mode'];
    base_source?: PriceList['base_source'];
    adjustment_value?: number;
    rounding_mode?: PriceList['rounding_mode'];
    rounding_step?: number;
    min_margin_percent?: number | null;
    source_rules?: PriceListSourceRulePayload[];
    items?: { product_id: string; variant_id?: string | null; min_quantity: number; price: number | null }[];
}

export interface PriceListItemPayload {
    product_id: string;
    variant_id?: string | null;
    min_quantity: number;
    price: number;
}

@Injectable({
    providedIn: 'root'
})
export class PriceListService {
    private http = inject(HttpClient);
    private api = inject(ApiService);

    private apiUrl = `${environment.apiUrl}/pricelists`;

    getPriceLists(type?: 'SALE' | 'PURCHASE', suppressError = false): Observable<PriceList[]> {
        let url = this.apiUrl;
        if (type) {
            url += `?type=${type}`;
        }
        return this.http.get<PriceList[]>(url, { headers: suppressError ? { 'X-Suppress-Error': 'true' } : undefined });
    }

    getPriceList(id: string, suppressError = false): Observable<PriceList> {
        return this.http.get<PriceList>(`${this.apiUrl}/${id}`, { headers: suppressError ? { 'X-Suppress-Error': 'true' } : undefined });
    }

    searchPriceLists(search: string, type: string, skip: number, limit: number): Observable<PriceList[]> {
        let params = new HttpParams().set('skip', skip).set('limit', limit);
        if (search.trim()) params = params.set('search', search.trim());
        if (type) params = params.set('type', type);
        return this.http.get<PriceList[]>(this.apiUrl, { params });
    }

    createPriceList(priceList: PriceListPayload): Observable<PriceList> {
        return this.http.post<PriceList>(this.apiUrl, priceList);
    }

    updatePriceList(id: string, priceList: Partial<PriceListPayload>): Observable<PriceList> {
        return this.http.put<PriceList>(`${this.apiUrl}/${id}`, priceList);
    }

    addPriceListItem(priceListId: string, item: PriceListItemPayload): Observable<PriceListItem> {
        return this.http.post<PriceListItem>(`${this.apiUrl}/${priceListId}/items`, item);
    }

    updatePriceListItem(priceListId: string, itemId: string, item: Partial<PriceListItemPayload>): Observable<PriceListItem> {
        return this.http.put<PriceListItem>(`${this.apiUrl}/${priceListId}/items/${itemId}`, item);
    }

    deletePriceListItem(priceListId: string, itemId: string): Observable<void> {
        return this.http.delete<void>(`${this.apiUrl}/${priceListId}/items/${itemId}`);
    }

    saveSourceRule(priceListId: string, rule: PriceListSourceRulePayload): Observable<PriceListSourceRule> {
        return this.http.post<PriceListSourceRule>(`${this.apiUrl}/${priceListId}/source-rules`, rule);
    }

    updateSourceRule(priceListId: string, ruleId: string, rule: Partial<PriceListSourceRulePayload>): Observable<PriceListSourceRule> {
        return this.http.put<PriceListSourceRule>(`${this.apiUrl}/${priceListId}/source-rules/${ruleId}`, rule);
    }

    deleteSourceRule(priceListId: string, ruleId: string): Observable<void> {
        return this.http.delete<void>(`${this.apiUrl}/${priceListId}/source-rules/${ruleId}`);
    }

    applyGlobalAdjustment(priceListId: string, payload: {
        percent: number;
        base_source?: PriceList['base_source'];
        preserve_overrides: boolean;
        rounding_mode?: PriceList['rounding_mode'];
        rounding_step?: number;
        min_margin_percent?: number;
    }): Observable<PriceList> {
        return this.http.post<PriceList>(`${this.apiUrl}/${priceListId}/global-adjustment`, payload);
    }

    exportPriceList(priceListId: string): Observable<Blob> {
        return this.api.getBlob(`/pricelists/${priceListId}/export.xlsx`);
    }

    importPriceList(priceListId: string, file: File, dryRun = true): Observable<PriceListImportResult> {
        const form = new FormData();
        form.append('file', file);
        return this.http.post<PriceListImportResult>(`${this.apiUrl}/${priceListId}/import.xlsx?dry_run=${dryRun}`, form);
    }
}

export interface PriceListImportResult {
    dry_run: boolean;
    rows_received: number;
    rows_applied: number;
    rows_created: number;
    rows_updated: number;
    rows_cleared: number;
    rows_failed: number;
    errors: string[];
}
