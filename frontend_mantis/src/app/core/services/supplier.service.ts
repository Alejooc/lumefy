import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Supplier {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    address?: string;
    tax_id?: string;
    price_list_id?: string;
    credit_limit?: number;
}

export interface SupplierPayload {
    name: string;
    email?: string;
    phone?: string;
    address?: string;
    tax_id?: string;
    price_list_id?: string;
}

@Injectable({
    providedIn: 'root'
})
export class SupplierService {
    private http = inject(HttpClient);

    private apiUrl = `${environment.apiUrl}/suppliers`;
    private readonly localErrors = { 'X-Suppress-Error': 'true' };

    getSuppliers(search = '', skip = 0, limit = 100): Observable<Supplier[]> {
        let params = new HttpParams().set('skip', skip).set('limit', limit);
        if (search.trim()) params = params.set('search', search.trim());
        return this.http.get<Supplier[]>(this.apiUrl, { params, headers: this.localErrors });
    }

    getSupplier(id: string): Observable<Supplier> {
        return this.http.get<Supplier>(`${this.apiUrl}/${id}`, { headers: this.localErrors });
    }

    createSupplier(supplier: SupplierPayload): Observable<Supplier> {
        return this.http.post<Supplier>(this.apiUrl, supplier, { headers: this.localErrors });
    }

    updateSupplier(id: string, supplier: Partial<SupplierPayload>): Observable<Supplier> {
        return this.http.put<Supplier>(`${this.apiUrl}/${id}`, supplier, { headers: this.localErrors });
    }

    deleteSupplier(id: string): Observable<unknown> {
        return this.http.delete<unknown>(`${this.apiUrl}/${id}`, { headers: this.localErrors });
    }
}
