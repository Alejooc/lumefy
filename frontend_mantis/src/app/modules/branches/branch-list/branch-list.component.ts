import { ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterModule } from '@angular/router';
import { Branch, BranchService } from '../../../core/services/branch.service';
import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { PanelServerList } from '../../../theme/shared/components/panel-server-list';

@Component({
    selector: 'app-branch-list',
    standalone: true,
    imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent, CommonModule, FormsModule, RouterModule],
    templateUrl: './branch-list.component.html'
})
export class BranchListComponent implements OnInit {
    private branchService = inject(BranchService);
    private cdr = inject(ChangeDetectorRef);
    readonly list = new PanelServerList<Branch>(() => this.loadBranches(), inject(DestroyRef));
    private request = 0;
    isLoading = false;
    loadError = '';

    ngOnInit(): void { this.loadBranches(); }

    loadBranches(): void {
        const request = ++this.request, revision = this.list.revision;
        this.isLoading = true;
        this.loadError = '';
        this.branchService.getBranchPage(this.list.query.trim(), this.list.page * this.list.pageSize, this.list.pageSize + 1).subscribe({
            next: data => {
                if (request !== this.request || revision !== this.list.revision) return;
                this.list.setRows(data);
                this.isLoading = false;
                this.cdr.markForCheck();
            },
            error: () => {
                if (request !== this.request || revision !== this.list.revision) return;
                this.isLoading = false;
                this.loadError = 'No se pudieron cargar las sucursales.';
                this.cdr.markForCheck();
            }
        });
    }
}
