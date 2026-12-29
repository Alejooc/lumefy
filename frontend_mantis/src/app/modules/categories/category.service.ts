import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '../../core/services/api.service';

export interface Category {
    id: string;
    name: string;
    description?: string;
    parent_id?: string;
    company_id?: string;
    is_active?: boolean;
}

@Injectable({
    providedIn: 'root'
})
export class CategoryService {
    private api = inject(ApiService);

    getCategories(search = '', skip = 0, limit = 100): Observable<Category[]> {
        return this.api.get<Category[]>('/categories', { search, skip, limit }, true);
    }

    getCategory(id: string): Observable<Category> {
        return this.api.get<Category>('/categories/' + id, {}, true);
    }

    createCategory(category: Partial<Category>): Observable<Category> {
        return this.api.post<Category>('/categories', category, undefined, true);
    }

    updateCategory(id: string, category: Partial<Category>): Observable<Category> {
        return this.api.put<Category>('/categories/' + id, category, true);
    }

    deleteCategory(id: string): Observable<Category> {
        return this.api.delete<Category>('/categories/' + id, true);
    }
}
