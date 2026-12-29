import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiService } from '../../core/services/api.service';
import { SaleItem } from 'src/app/core/services/sale.service';

export interface PackageType {
    id: string;
    name: string;
    width: number;
    height: number;
    length: number;
    max_weight: number;
}

export interface PickingUpdate {
    sale_item_id: string;
    quantity_picked: number;
}

export interface SalePackage {
    id: string;
    sale_id: string;
    package_type_id?: string;
    tracking_number?: string;
    carrier?: string;
    service_level?: string;
    weight: number;
    shipping_label_url?: string;
    items: SalePackageItem[];
    package_type?: PackageType;
}

export interface SalePackageItem {
    id: string;
    package_id: string;
    sale_item_id: string;
    quantity: number;
    sale_item?: SaleItem;
}

export interface CreatePackageRequest {
    sale_id: string;
    package_type_id?: string;
    tracking_number?: string;
    carrier?: string;
    service_level?: string;
    weight: number;
    shipping_label_url?: string;
    items: {
        sale_item_id: string;
        quantity: number;
    }[];
}

@Injectable({
    providedIn: 'root'
})
export class LogisticsService {
    private api = inject(ApiService);
    private basePath = '/logistics';

    // --- Package Types ---
    getPackageTypes(params: Record<string, string | number> = {}): Observable<PackageType[]> {
        return this.api.get<PackageType[]>(`${this.basePath}/package-types`, params, true);
    }

    createPackageType(data: Partial<PackageType>): Observable<PackageType> {
        return this.api.post<PackageType>(`${this.basePath}/package-types`, data, undefined, true);
    }

    updatePackageType(id: string, data: Partial<PackageType>): Observable<PackageType> {
        return this.api.put<PackageType>(`${this.basePath}/package-types/${id}`, data, true);
    }

    deletePackageType(id: string): Observable<unknown> {
        return this.api.delete<unknown>(`${this.basePath}/package-types/${id}`, true);
    }

    // --- Picking ---
    updatePickingItem(data: PickingUpdate): Observable<boolean> {
        return this.api.post<boolean>(`${this.basePath}/picking/update-item`, data, undefined, true);
    }

    // --- Packages ---
    getPackages(saleId: string): Observable<SalePackage[]> {
        return this.api.get<SalePackage[]>(`${this.basePath}/packages/${saleId}`, {}, true);
    }

    createPackage(data: CreatePackageRequest): Observable<SalePackage> {
        return this.api.post<SalePackage>(`${this.basePath}/packages`, data, undefined, true);
    }
}
