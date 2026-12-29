import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { ChangeDetectorRef, Component, OnInit, OnDestroy, TemplateRef, inject } from '@angular/core';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { FormsModule } from '@angular/forms';
import { PanelDialogService } from 'src/app/theme/shared/services/panel-dialog.service';
import { SharedModule } from '../../../theme/shared/shared.module';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { LogisticsService, PackageType } from '../logistics.service';

@Component({
    selector: 'app-package-types',
    standalone: true,
    imports: [PanelHeaderComponent, PanelPaginationComponent, FormsModule, SharedModule],
    templateUrl: './package-types.component.html',
    styleUrls: ['./package-types.component.scss']
})
export class PackageTypesComponent implements OnInit, OnDestroy {
    packageTypes: PackageType[] = [];
    loading = false;
    loadError = '';
    hasLoaded = false;
    editMode = false;
    saving = false;
    formError = '';
    form: Partial<PackageType> = { name: '', width: 0, height: 0, length: 0, max_weight: 0 };
    editingId: string | null = null;
    query = '';
    page = 0;
    readonly pageSize = 30;
    hasNext = false;
    private request = 0;
    private timer?: ReturnType<typeof setTimeout>;

    private logisticsService = inject(LogisticsService);
    private modalService = inject(PanelDialogService);
    private swal = inject(SweetAlertService);
    private cdr = inject(ChangeDetectorRef);

    ngOnInit() {
        this.loadTypes();
    }

    ngOnDestroy(): void { clearTimeout(this.timer); this.request++; }

    search(value: string): void {
        this.query = value; this.page = 0; this.request++;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.loadTypes(), 300);
    }

    changePage(page: number): void {
        if (this.loading || page < 0 || (page > this.page && !this.hasNext)) return;
        this.page = page; this.loadTypes();
    }

    loadTypes() {
        clearTimeout(this.timer);
        const request = ++this.request;
        this.loading = true;
        this.loadError = '';
        this.logisticsService.getPackageTypes({ search:this.query.trim(), skip:this.page*this.pageSize, limit:this.pageSize+1 }).subscribe({
            next: (data) => {
                if (request !== this.request) return;
                if (!data.length && this.page > 0) { this.page--; this.loadTypes(); return; }
                this.hasNext = data.length > this.pageSize;
                this.packageTypes = data.slice(0, this.pageSize);
                this.hasLoaded = true;
                this.loading = false;
                this.cdr.detectChanges();
            },
            error: () => {
                if (request !== this.request) return;
                this.loading = false;
                this.loadError = 'No se pudieron cargar los tipos de empaque.';
            }
        });
    }

    openModal(content: TemplateRef<unknown>, type?: PackageType) {
        this.formError = '';
        if (type) {
            this.editMode = true;
            this.editingId = type.id;
            this.form = { name: type.name, width: type.width, height: type.height, length: type.length, max_weight: type.max_weight };
        } else {
            this.editMode = false;
            this.editingId = null;
            this.form = { name: '', width: 0, height: 0, length: 0, max_weight: 0 };
        }
        this.modalService.open(content, { centered: true, ariaLabelledBy: 'package-type-modal-title' });
    }

    save() {
        if (this.saving) return;
        if (!this.form.name?.trim()) {
            this.formError = 'El nombre es requerido.';
            document.getElementById('package-type-name')?.focus();
            return;
        }
        if ([this.form.width, this.form.height, this.form.length, this.form.max_weight]
            .some(value => typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
            this.formError = 'Las dimensiones y el peso deben ser números mayores o iguales a cero.';
            return;
        }
        this.form.name = this.form.name.trim();
        this.formError = '';
        this.saving = true;

        const request$ =
            this.editMode && this.editingId
                ? this.logisticsService.updatePackageType(this.editingId, this.form)
                : this.logisticsService.createPackageType(this.form);

        request$.subscribe({
            next: () => {
                this.saving = false;
                this.modalService.dismissAll();
                this.swal.success('Exito', this.editMode ? 'Tipo de empaque actualizado' : 'Tipo de empaque creado');
                this.loadTypes();
            },
            error: () => {
                this.saving = false;
                this.formError = 'No se pudo guardar. Tus datos se conservaron para reintentar.';
            }
        });
    }

    deleteType(type: PackageType) {
        this.swal.confirm('Eliminar', `Eliminar el tipo de empaque "${type.name}"?`).then((result) => {
            if (result.isConfirmed) {
                this.logisticsService.deletePackageType(type.id).subscribe({
                    next: () => {
                        this.swal.success('Eliminado', 'Tipo de empaque eliminado');
                        this.loadTypes();
                    },
                    error: () => {
                        this.swal.error('Error', 'No se pudo eliminar');
                    }
                });
            }
        });
    }

    getDimensions(type: PackageType): string {
        return `${type.width} x ${type.height} x ${type.length} cm`;
    }
}
