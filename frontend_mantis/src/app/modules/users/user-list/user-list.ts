import { Component, OnInit, ChangeDetectorRef, inject } from '@angular/core';
import { UserService } from '../user.service';
import { User } from '../user.model';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { PermissionService } from '../../../core/services/permission.service';

@Component({
  selector: 'app-user-list',
  templateUrl: './user-list.html',
  styleUrls: ['./user-list.scss'],
  standalone: false
})
export class UserListComponent implements OnInit {
  private userService = inject(UserService);
  private swal = inject(SweetAlertService);
  private permissionService = inject(PermissionService);
  private cd = inject(ChangeDetectorRef);

  users: User[] = [];
  isLoading = false;
  canManageRoles = false;
  canManageUsers = false;
  search = '';
  private appliedSearch = '';
  page = 0;
  readonly pageSize = 25;
  hasNext = false;
  loadError = '';
  private requestId = 0;

  ngOnInit(): void {
    this.canManageUsers = this.permissionService.hasPermission('manage_users');
    this.canManageRoles = this.canManageUsers && this.permissionService.hasPermission('manage_company');
    this.loadUsers();
  }

  loadUsers() {
    const request = ++this.requestId;
    this.isLoading = true;
    this.loadError = '';
    this.userService.getUsers({ search: this.appliedSearch, skip: String(this.page * this.pageSize), limit: String(this.pageSize + 1) }).subscribe({
      next: (data) => {
        if (request !== this.requestId) return;
        this.hasNext = data.length > this.pageSize;
        this.users = data.slice(0, this.pageSize);
        this.isLoading = false;
        this.cd.detectChanges(); // Force update
      },
      error: (err) => {
        if (request !== this.requestId) return;
        console.error('API Error:', err);
        this.isLoading = false;
        this.loadError = 'No se pudieron cargar los usuarios.';
        this.cd.markForCheck();
      }
    });
  }

  searchUsers(): void { this.appliedSearch = this.search.trim(); this.page = 0; this.loadUsers(); }
  changePage(delta: number): void {
    if (this.isLoading || this.page + delta < 0 || (delta > 0 && !this.hasNext)) return;
    this.page += delta; this.loadUsers();
  }

  deleteUser(id: string) {
    this.swal.confirm('¿Estás seguro?', 'El usuario no podrá acceder al sistema.').then((result) => {
      if (result.isConfirmed) {
        this.userService.deleteUser(id).subscribe({
          next: () => {
            this.swal.success('Usuario eliminado');
            this.loadUsers();
          },
          error: (err) => {
            console.error(err);
            this.swal.error('Error', 'No se pudo eliminar el usuario.');
          }
        });
      }
    });
  }
}
