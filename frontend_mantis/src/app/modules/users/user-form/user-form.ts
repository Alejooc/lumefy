import { Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { UserService } from '../user.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { Role } from '../user.model';

@Component({
  selector: 'app-user-form',
  templateUrl: './user-form.html',
  styleUrls: ['./user-form.scss'],
  standalone: false
})
export class UserFormComponent implements OnInit, OnDestroy {
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private userService = inject(UserService);
  private swal = inject(SweetAlertService);

  userForm: FormGroup;
  isEditMode = false;
  userId: string | null = null;
  roles: Role[] = [];
  rolesLoading = false;
  rolesError = '';
  isLoading = false;
  recordLoaded = true;
  loadError = '';
  private loadRequest = 0;

  constructor() {
    this.userForm = this.fb.group({
      full_name: ['', Validators.required],
      email: ['', [Validators.required, Validators.email]],
      password: ['', Validators.minLength(6)],
      role_id: [null, Validators.required],
      is_active: [true]
    });
  }

  ngOnInit(): void {
    this.loadRoles();
    this.userId = this.route.snapshot.paramMap.get('id');
    if (this.userId) {
      this.isEditMode = true;
      this.loadUser(this.userId);
    } else {
      this.userForm.get('password')?.setValidators([Validators.required, Validators.minLength(6)]);
    }
  }

  loadRoles() {
    this.rolesLoading = true;
    this.rolesError = '';
    this.userService.getRoles(true).subscribe({ next: roles => {
      this.rolesLoading = false;
      const priority: Record<string, number> = {
        ADMINISTRADOR: 1,
        GERENTE: 2,
        VENTAS_POS: 3,
        LOGISTICA: 4,
        INVENTARIO_COMPRAS: 5,
        REPORTES: 6
      };

      this.roles = [...roles].sort((a, b) => {
        const aKey = (a.name || '').toUpperCase();
        const bKey = (b.name || '').toUpperCase();
        const aPriority = priority[aKey] ?? 99;
        const bPriority = priority[bKey] ?? 99;
        if (aPriority !== bPriority) return aPriority - bPriority;
        return a.name.localeCompare(b.name);
      });
    }, error: () => {
      this.rolesLoading = false;
      this.rolesError = 'No se pudieron cargar los roles disponibles.';
    } });
  }

  get selectedRoleDescription(): string {
    const selectedRoleId = this.userForm.get('role_id')?.value;
    const selectedRole = this.roles.find(r => r.id === selectedRoleId);
    return selectedRole?.description || '';
  }

  loadUser(id: string) {
    const request = ++this.loadRequest;
    this.isLoading = true;
    this.recordLoaded = false;
    this.loadError = '';
    this.userService.getUser(id, true).subscribe({
      next: (user) => {
        if (request !== this.loadRequest || id !== this.userId) return;
        this.userForm.patchValue({
          full_name: user.full_name,
          email: user.email,
          role_id: user.role_id,
          is_active: user.is_active
        });
        this.userForm.markAsPristine();
        this.recordLoaded = true;
        this.isLoading = false;
      },
      error: () => {
        if (request !== this.loadRequest || id !== this.userId) return;
        this.isLoading = false;
        this.loadError = 'No se pudieron cargar los datos del usuario.';
      }
    });
  }

  retryLoad(): void { if (this.userId) this.loadUser(this.userId); }
  ngOnDestroy(): void { this.loadRequest++; }
  get isSaving(): boolean { return this.isLoading; }
  hasUnsavedChanges(): boolean { return this.userForm.dirty; }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.userForm.dirty || this.isLoading) { event.preventDefault(); event.returnValue = ''; }
  }

  onSubmit() {
    if (this.isLoading || this.rolesLoading || !!this.rolesError || (this.isEditMode && !this.recordLoaded)) return;
    if (this.userForm.invalid) {
      this.userForm.markAllAsTouched();
      return;
    }

    this.isLoading = true;
    const userData = this.userForm.value;

    if (this.isEditMode && !userData.password) {
      delete userData.password;
    }

    const request$ = this.isEditMode
      ? this.userService.updateUser(this.userId!, userData)
      : this.userService.createUser(userData);

    request$.subscribe({
      next: () => {
        this.isLoading = false;
        this.userForm.markAsPristine();
        this.swal.success(this.isEditMode ? 'Usuario actualizado' : 'Usuario creado');
        this.router.navigate(['/users']);
      },
      error: (err) => {
        console.error(err);
        this.swal.error(err.error?.detail || 'Error al guardar usuario');
        this.isLoading = false;
      }
    });
  }
}
