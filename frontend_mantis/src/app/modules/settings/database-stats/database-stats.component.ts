import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { Component, OnInit, inject, ChangeDetectorRef } from '@angular/core';
import { CommonModule } from '@angular/common';
import { AdminService, DatabaseStat } from 'src/app/modules/admin/admin.service';

@Component({
    selector: 'app-database-stats',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, CommonModule],
    templateUrl: './database-stats.component.html',
    styles: [`
    .progress { height: 6px; }
  `]
})
export class DatabaseStatsComponent implements OnInit {
    private adminService = inject(AdminService);
    private cdr = inject(ChangeDetectorRef); // Injected

    stats: DatabaseStat[] = [];
    loading = false;
    loadError = '';
    totalDatabaseSize = 0;

    ngOnInit() {
        this.loadStats();
    }

    loadStats() {
        this.loading = true;
        this.loadError = '';
        this.adminService.getDatabaseStats(true).subscribe({
            next: (data) => {
                this.stats = data;
                this.loading = false;
                this.totalDatabaseSize = data.reduce((acc, curr) => acc + (curr.total_size_bytes || 0), 0);
                this.cdr.detectChanges();
            },
            error: () => {
                this.stats = [];
                this.totalDatabaseSize = 0;
                this.loadError = 'No se pudieron cargar las estadísticas de la base de datos.';
                this.loading = false;
                this.cdr.detectChanges();
            }
        });
    }

    maxSizeBytes(): number {
        if (this.stats.length === 0) return 0;
        return Math.max(...this.stats.map((s) => s.total_size_bytes || 0));
    }

    getPercent(bytes: number): number {
        const max = this.maxSizeBytes();
        if (max === 0) return 0;
        return (bytes / max) * 100;
    }
}
