import { PanelTableDirective } from '../../../theme/shared/components/panel-table.directive';
import { PanelActionDirective } from '../../../theme/shared/components/panel-action.directive';
import { PanelHeaderComponent } from '../../../theme/shared/components/panel-header.component';
import { PanelServerList } from '../../../theme/shared/components/panel-server-list';
import { PanelPaginationComponent } from '../../../theme/shared/components/panel-pagination.component';
import { ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { Branch, BranchService } from '../../../core/services/branch.service';
import { AuthService } from '../../../core/services/auth.service';
import { InventoryLot, InventoryService } from '../inventory.service';

@Component({
  selector: 'app-inventory-lots',
  standalone: true,
  imports: [PanelTableDirective, PanelActionDirective, PanelHeaderComponent, PanelPaginationComponent, CommonModule, FormsModule],
  templateUrl: './inventory-lots.component.html'
})
export class InventoryLotsComponent implements OnInit {
  lots: InventoryLot[] = [];
  branches: Branch[] = [];
  selectedBranchId = '';
  readonly list = new PanelServerList<InventoryLot>(() => this.loadLots(), inject(DestroyRef));
  loading = false;
  loadError = '';
  branchesLoadError = '';
  hasLoaded = false;
  private lotsRequestId = 0;

  private readonly inventory = inject(InventoryService);
  private readonly branchService = inject(BranchService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly auth = inject(AuthService);
  readonly currencyCode = this.auth.currentCompanyValue?.currency || this.auth.currentUserValue?.company?.currency || 'USD';

  ngOnInit(): void {
    this.loadBranches();
    this.loadLots();
  }

  loadBranches(): void {
    this.branchesLoadError = '';
    this.branchService.getBranches(true).subscribe({
      next: branches => { this.branches = branches; this.cdr.detectChanges(); },
      error: () => { this.branchesLoadError = 'No se pudieron cargar las sucursales.'; this.cdr.detectChanges(); }
    });
  }

  loadLots(): void {
    const requestId = ++this.lotsRequestId;
    const revision = this.list.revision;
    this.loading = true;
    this.loadError = '';
    this.inventory.getLots(this.selectedBranchId || undefined, this.list.query, this.list.page * this.list.pageSize, this.list.pageSize + 1).subscribe({
      next: lots => { if (requestId !== this.lotsRequestId || revision !== this.list.revision) return; this.lots = lots; this.list.setRows(lots); this.hasLoaded = true; this.loading = false; this.cdr.detectChanges(); },
      error: () => { if (requestId !== this.lotsRequestId || revision !== this.list.revision) return; this.loadError = 'No se pudieron cargar los lotes y seriales.'; this.loading = false; this.cdr.detectChanges(); }
    });
  }

  expiryClass(expiryDate?: string): string {
    if (!expiryDate) return '';
    const days = (new Date(expiryDate).getTime() - Date.now()) / 86400000;
    return days < 0 ? 'text-danger fw-semibold' : days <= 30 ? 'text-warning fw-semibold' : '';
  }
}
