import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Branch {
    id: string;
    name: string;
    is_warehouse: boolean;
    allow_pos: boolean;
    address?: string;
    phone?: string;
}

@Injectable({
    providedIn: 'root'
})
export class BranchService {
    private http = inject(HttpClient);

    private apiUrl = `${environment.apiUrl}/branches`;

    getBranches(suppressGlobalError = false): Observable<Branch[]> {
        return this.http.get<Branch[]>(this.apiUrl, suppressGlobalError ? { headers: { 'X-Suppress-Error': 'true' } } : {});
    }

    getBranchPage(search: string, skip: number, limit: number): Observable<Branch[]> {
        const params = new HttpParams().set('search', search).set('skip', skip).set('limit', limit);
        return this.http.get<Branch[]>(this.apiUrl, { params, headers: { 'X-Suppress-Error': 'true' } });
    }
}
