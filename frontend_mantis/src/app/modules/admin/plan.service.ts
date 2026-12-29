import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../../environments/environment';

export interface Plan {
    id: string;
    name: string;
    code: string;
    description?: string;
    price: number;
    currency: string;
    duration_days: number;
    button_text?: string;
    features: string[] | Record<string, boolean | string>;
    limits: Record<string, unknown>;
    is_active: boolean;
    is_public: boolean;
}

export interface PlanPayload {
    name: string;
    code: string;
    description?: string;
    price: number;
    currency: string;
    duration_days: number;
    button_text?: string;
    features: string[] | Record<string, boolean | string>;
    limits: Record<string, unknown>;
    is_active: boolean;
    is_public: boolean;
}

@Injectable({
    providedIn: 'root'
})
export class PlanService {
    private apiUrl = `${environment.apiUrl}/plans`;
    private http = inject(HttpClient);

    getPlans(): Observable<Plan[]> {
        return this.http.get<Plan[]>(`${this.apiUrl}/`);
    }

    getAllPlans(suppressGlobalError = false): Observable<Plan[]> {
        const headers = suppressGlobalError ? new HttpHeaders({ 'X-Suppress-Error': 'true' }) : undefined;
        return this.http.get<Plan[]>(`${this.apiUrl}/all`, headers ? { headers } : {});
    }

    createPlan(plan: PlanPayload, suppressGlobalError = false): Observable<Plan> {
        // FastAPI defines the collection endpoint with a trailing slash. Posting
        // to the canonical URL avoids a proxy-dependent 307 redirect in production.
        const headers = suppressGlobalError ? new HttpHeaders({ 'X-Suppress-Error': 'true' }) : undefined;
        return this.http.post<Plan>(`${this.apiUrl}/`, plan, headers ? { headers } : {});
    }

    updatePlan(id: string, plan: Partial<PlanPayload>, suppressGlobalError = false): Observable<Plan> {
        const headers = suppressGlobalError ? new HttpHeaders({ 'X-Suppress-Error': 'true' }) : undefined;
        return this.http.put<Plan>(`${this.apiUrl}/${id}`, plan, headers ? { headers } : {});
    }
}
