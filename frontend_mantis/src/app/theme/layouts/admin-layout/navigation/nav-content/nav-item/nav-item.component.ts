// Angular import
import { Component, input, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Router, RouterModule } from '@angular/router';

// Project import
import { NavigationItem } from '../../navigation';
import { LayoutStateService } from 'src/app/theme/shared/service/layout-state.service';
import { SharedModule } from 'src/app/theme/shared/shared.module';

@Component({
  selector: 'app-nav-item',
  imports: [CommonModule, SharedModule, RouterModule],
  templateUrl: './nav-item.component.html',
  styleUrls: ['./nav-item.component.scss']
})
export class NavItemComponent {
  // public props
  readonly item = input.required<NavigationItem>();

  private router = inject(Router);
  private layout = inject(LayoutStateService);

  closeOtherMenu(event: MouseEvent) {
    if (!(event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) &&
      this.router.url.split(/[?#]/)[0] === this.item().url) this.layout.closeNavCollapsedMob();
  }
}
