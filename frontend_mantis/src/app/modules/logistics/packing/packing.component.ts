import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, TemplateRef, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { FormArray, FormBuilder, FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { NgbNavModule } from '@ng-bootstrap/ng-bootstrap';
import { PanelDialogService } from 'src/app/theme/shared/services/panel-dialog.service';
import Swal from 'src/app/theme/shared/services/panel-alert';
import { Sale, SaleItem, SaleService } from '../../../core/services/sale.service';
import { CreatePackageRequest, LogisticsService, PackageType, SalePackage } from '../logistics.service';

interface UnpackedSaleItem extends SaleItem {
    id: string;
    packed: number;
}

interface PackageItemFormValue {
    sale_item_id: string;
    product_name: string;
    product_sku: string;
    max_quantity: number;
    quantity: number;
}

type PackageItemFormGroup = FormGroup<{
    sale_item_id: FormControl<string>;
    product_name: FormControl<string>;
    product_sku: FormControl<string>;
    max_quantity: FormControl<number>;
    quantity: FormControl<number>;
}>;

@Component({
    selector: 'app-packing',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule, RouterModule, FormsModule, ReactiveFormsModule, NgbNavModule],
    templateUrl: './packing.component.html',
    styleUrls: ['./packing.component.scss']
})
export class PackingComponent implements OnInit {
    savingPackage = false;
    dispatching = false;
    packageError = '';
    packageUncertain = false;
    reconciling = false;
    pendingSearch = '';
    packageSearch = '';
    saleId: string | null = null;
    sale: Sale | null = null;
    packages: SalePackage[] = [];
    packageTypes: PackageType[] = [];
    loading = { sale: false, packageTypes: false, packages: false };
    loadErrors: Partial<Record<'sale' | 'packageTypes' | 'packages', string>> = {};
    loaded = { sale: false, packageTypes: false, packages: false };
    activeTab = 1;
    packageForm: FormGroup;

    private route = inject(ActivatedRoute);
    private router = inject(Router);
    private saleService = inject(SaleService);
    private logisticsService = inject(LogisticsService);
    private fb = inject(FormBuilder);
    private modalService = inject(PanelDialogService);
    private cdr = inject(ChangeDetectorRef);

    constructor() {
        this.packageForm = this.fb.group({
            package_type_id: [null, Validators.required],
            carrier: [''],
            service_level: [''],
            tracking_number: [''],
            weight: [0, Validators.min(0)],
            items: this.fb.array<PackageItemFormGroup>([])
        });
    }

    ngOnInit() {
        this.saleId = this.route.snapshot.paramMap.get('id');
        if (this.saleId) this.loadData();
    }

    loadData() {
        if (!this.saleId) return;
        this.loadSale();
        this.loadPackageTypes();
        this.loadPackages();
    }

    loadSale(): void {
        if (!this.saleId) return;
        this.loading.sale = true; delete this.loadErrors.sale;
        this.saleService.getSale(this.saleId).subscribe({
            next: sale => { this.sale = sale; this.loaded.sale = true; this.loading.sale = false; this.cdr.detectChanges(); },
            error: () => { this.loading.sale = false; this.loadErrors.sale = 'No se pudo cargar la venta.'; this.cdr.detectChanges(); }
        });
    }

    loadPackageTypes(): void {
        this.loading.packageTypes = true; delete this.loadErrors.packageTypes;
        this.logisticsService.getPackageTypes().subscribe({
            next: types => { this.packageTypes = types; this.loaded.packageTypes = true; this.loading.packageTypes = false; this.cdr.detectChanges(); },
            error: () => { this.loading.packageTypes = false; this.loadErrors.packageTypes = 'No se pudieron cargar los tipos de empaque.'; this.cdr.detectChanges(); }
        });
    }

    loadPackages(): void {
        if (!this.saleId) return;
        this.loading.packages = true; delete this.loadErrors.packages;
        this.logisticsService.getPackages(this.saleId).subscribe({
            next: packages => { this.packages = packages; this.loaded.packages = true; this.loading.packages = false; this.cdr.detectChanges(); },
            error: () => { this.loading.packages = false; this.loadErrors.packages = 'No se pudieron cargar los paquetes existentes.'; this.cdr.detectChanges(); }
        });
    }

    getUnpackedItems(): UnpackedSaleItem[] {
        if (!this.sale?.items) return [];
        const items: UnpackedSaleItem[] = this.sale.items
            .filter((item): item is SaleItem & { id: string } => !!item.id && item.product?.product_type !== 'SERVICE')
            .map((item) => ({ ...item, id: item.id, packed: 0 }));

        const byId = new Map(items.map(item => [item.id, item]));
        this.packages.forEach(pkg => pkg.items.forEach(packageItem => {
            const item = byId.get(packageItem.sale_item_id);
            if (item) item.packed += Number(packageItem.quantity);
        }));

        return items.filter((item) => (item.quantity_picked || 0) - item.packed > 0);
    }

    get preparedUnits(): number {
        return (this.sale?.items || []).filter(item => item.product?.product_type !== 'SERVICE')
            .reduce((total, item) => total + Number(item.quantity_picked || 0), 0);
    }

    get packedUnits(): number {
        return this.packages.reduce((total, pkg) => total + pkg.items.reduce((sum, item) => sum + Number(item.quantity || 0), 0), 0);
    }

    get pendingPackingUnits(): number {
        return Math.max(0, this.preparedUnits - this.packedUnits);
    }

    get canFinishPacking(): boolean {
        return !!this.sale && this.loaded.sale && this.loaded.packages &&
            this.sale.status === 'PACKING' && !this.dispatching &&
            !this.loadErrors.sale && !this.loadErrors.packages && this.getUnpackedItems().length === 0 &&
            (this.sale.items || []).filter(item => item.product?.product_type !== 'SERVICE')
                .every(item => Number(item.quantity_picked || 0) >= Number(item.quantity || 0));
    }

    get draftPackageUnits(): number {
        return this.itemsFormArray.controls.reduce((sum, control) => sum + Number(control.controls.quantity.value || 0), 0);
    }

    private matchesProduct(name: string, sku: string, search: string): boolean {
        const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        return normalize(name + ' ' + sku).includes(normalize(search.trim()));
    }

    get visiblePendingItems(): UnpackedSaleItem[] {
        return this.getUnpackedItems().filter(item =>
            this.matchesProduct(item.product?.name || '', item.product?.sku || '', this.pendingSearch));
    }

    get visiblePackageItems(): { control: PackageItemFormGroup; index: number }[] {
        return this.itemsFormArray.controls.map((control, index) => ({ control, index }))
            .filter(({ control }) => this.matchesProduct(control.controls.product_name.value,
                control.controls.product_sku.value, this.packageSearch));
    }

    get itemsFormArray(): FormArray<PackageItemFormGroup> {
        return this.packageForm.get('items') as FormArray<PackageItemFormGroup>;
    }

    createPackage(content: TemplateRef<unknown>) {
        this.packageError = '';
        this.packageUncertain = false;
        this.packageSearch = '';
        this.packageForm.reset({ package_type_id: null, carrier: '', service_level: '', tracking_number: '', weight: 0 });
        this.itemsFormArray.clear();

        const unpacked = this.getUnpackedItems();
        unpacked.forEach((item) => {
            const remaining = (item.quantity_picked || 0) - item.packed;
            this.itemsFormArray.push(
                this.fb.group({
                    sale_item_id: this.fb.nonNullable.control(item.id),
                    product_name: this.fb.nonNullable.control(item.product?.name || 'Producto'),
                    product_sku: this.fb.nonNullable.control(item.product?.sku || ''),
                    max_quantity: this.fb.nonNullable.control(remaining),
                    quantity: this.fb.nonNullable.control(remaining, [Validators.min(0), Validators.max(remaining)])
                })
            );
        });

        this.modalService.open(content, { size: 'lg', ariaLabelledBy: 'packing-package-modal-title', keyboard: true,
            beforeDismiss: () => !this.savingPackage && !this.packageUncertain && !this.reconciling });
    }

    onSubmitPackage() {
        if (!this.saleId || this.savingPackage || this.packageUncertain || this.packageForm.invalid) return;
        this.packageError = '';
        const formVal = this.packageForm.value as {
            package_type_id: string | null;
            carrier: string;
            service_level: string;
            tracking_number: string;
            weight: number;
            items: PackageItemFormValue[];
        };

        const selectedItems = (formVal.items || [])
            .filter((item) => item.quantity > 0)
            .map((item) => ({
                sale_item_id: item.sale_item_id,
                quantity: item.quantity
            }));

        if (selectedItems.length === 0) {
            Swal.fire('Atencion', 'Debes seleccionar al menos un producto para empacar', 'warning');
            return;
        }

        this.savingPackage = true;
        const payload: CreatePackageRequest = {
            sale_id: this.saleId,
            package_type_id: formVal.package_type_id || undefined,
            carrier: formVal.carrier || undefined,
            service_level: formVal.service_level || undefined,
            tracking_number: formVal.tracking_number || undefined,
            weight: Number(formVal.weight || 0),
            items: selectedItems
        };

        this.logisticsService.createPackage(payload).subscribe({
            next: (pkg) => {
                this.savingPackage = false;
                this.packages.push(pkg);
                this.modalService.dismissAll();
                this.cdr.detectChanges();
                Swal.fire('Exito', 'Paquete creado', 'success');
            },
            error: error => {
                this.savingPackage = false;
                this.packageUncertain = !error?.status || error.status >= 500;
                this.packageError = typeof error?.error?.detail === 'string' ? error.error.detail :
                    'No se pudo crear el paquete. Revisa el contenido y vuelve a intentarlo.';
                if (this.packageUncertain) this.packageError = 'No se pudo confirmar el resultado. Consulta los paquetes antes de volver a crear uno.';
                this.cdr.detectChanges();
            }
        });
    }

    reconcilePackages(): void {
        if (!this.saleId || this.reconciling) return;
        this.reconciling = true;
        this.logisticsService.getPackages(this.saleId).subscribe({
            next: packages => {
                this.packages = packages;
                this.reconciling = false;
                this.packageUncertain = false;
                this.modalService.dismissAll();
                this.cdr.detectChanges();
            },
            error: () => {
                this.reconciling = false;
                this.packageError = 'No se pudieron consultar los paquetes. Intenta de nuevo.';
                this.cdr.detectChanges();
            }
        });
    }

    finishPacking() {
        if (!this.saleId || !this.canFinishPacking) return;
        const unpacked = this.getUnpackedItems();
        if (unpacked.length > 0) {
            Swal.fire(
                'Empaque incompleto',
                'Empaca todas las unidades antes de despachar la orden.',
                'warning'
            );
            return;
        }

        this.dispatching = true;
        Swal.fire({
            title: 'Finalizar Empaque',
            text: 'Marcar como despachado?',
            icon: 'question',
            showCancelButton: true,
            confirmButtonText: 'Si, despachar'
        }).then((result) => {
            if (!result.isConfirmed) { this.dispatching = false; return; }
            this.saleService.updateStatus(this.saleId as string, 'DISPATCHED').subscribe({
                next: () => {
                    this.dispatching = false;
                    this.cdr.detectChanges();
                    Swal.fire('Exito', 'Orden despachada', 'success').then(() => {
                        this.router.navigate(['/sales/view', this.saleId]);
                    });
                },
            error: (error) => {
                this.dispatching = false;
                this.cdr.detectChanges();
                Swal.fire('Error', error?.error?.detail || 'No se pudo actualizar estado', 'error');
                }
            });
        });
    }
}
