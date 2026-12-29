// angular import
import { Component, HostListener, output, inject } from '@angular/core';

// project import
import { SharedModule } from 'src/app/theme/shared/shared.module';
import { NavLeftComponent } from './nav-left/nav-left.component';
import { NavRightComponent } from './nav-right/nav-right.component';
import { LayoutStateService } from 'src/app/theme/shared/service/layout-state.service';
import { FormsModule } from '@angular/forms';

@Component({
  selector: 'app-nav-bar',
  imports: [SharedModule, NavLeftComponent, NavRightComponent, FormsModule],
  templateUrl: './nav-bar.component.html',
  styleUrls: ['./nav-bar.component.scss']
})
export class NavBarComponent {
  readonly mobileOpen = inject(LayoutStateService).navCollapsedMob;
  // public props
  readonly NavCollapse = output();
  readonly NavCollapsedMob = output<void>();
  readonly NavCloseCollapsedMob = output<void>();

  navCollapsed;
  windowWidth: number;
  navCollapsedMob;

  // Constructor
  constructor() {
    this.windowWidth = window.innerWidth;
    this.navCollapsedMob = false;
  }

  // public method
  navCollapse() {
    if (this.windowWidth >= 1025) {
      this.navCollapsed = !this.navCollapsed;
      this.NavCollapse.emit();
    }
  }

  @HostListener('window:resize', ['$event'])
  // eslint-disable-next-line
  onWindowResize(event: any): void {
    this.windowWidth = event.target.innerWidth;
    this.NavCloseCollapsedMob.emit();
  }

  navCollapseMob(): void {
    this.NavCollapsedMob.emit();
  }
}
