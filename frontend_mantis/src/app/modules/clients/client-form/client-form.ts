import { Component, HostListener, OnDestroy, OnInit, inject } from '@angular/core';
import { FormBuilder, FormGroup, Validators } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { ClientService } from '../client.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { forkJoin } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { PriceList, PriceListService } from '../../../core/services/pricelist.service';

@Component({
  selector: 'app-client-form',
  templateUrl: './client-form.html',
  styleUrls: ['./client-form.scss'],
  standalone: false
})
export class ClientFormComponent implements OnInit, OnDestroy {
  private readonly taxIdPattern = /^[A-Za-z0-9 ./-]+$/;
  private readonly phonePattern = /^[0-9()+\- ]+$/;
  private fb = inject(FormBuilder);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private clientService = inject(ClientService);
  private auth = inject(AuthService);
  private priceListService = inject(PriceListService);
  private swal = inject(SweetAlertService);

  form: FormGroup;
  isEdit = false;
  id: string | null = null;
  isLoading = false;
  recordLoaded = true;
  loadError = '';
  private loadRequest = 0;
  priceLists: PriceList[] = [];
  canAssignPriceList = false;
  priceListLoadError = '';
  private returnQueryParams: Record<string, string | number> = {};

  constructor() {
    this.form = this.fb.group({
      name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(120)]],
      tax_id: ['', [Validators.maxLength(30), Validators.pattern(this.taxIdPattern)]],
      email: ['', [Validators.email]],
      phone: ['', [Validators.maxLength(25), Validators.pattern(this.phonePattern)]],
      address: ['', [Validators.maxLength(180)]],
      notes: ['', [Validators.maxLength(500)]],
      status: ['active', Validators.required],
      tags: [null],
      credit_limit: [0, [Validators.min(0)]],
      price_list_id: [null]
    });
  }

  ngOnInit(): void {
    const queryParams = this.route.snapshot.queryParamMap;
    const returnSearch = queryParams.get('q');
    const returnStatus = queryParams.get('status');
    const returnSkip = Number(queryParams.get('skip') || 0);
    this.returnQueryParams = {
      ...(returnSearch ? { q: returnSearch } : {}),
      ...(returnStatus ? { status: returnStatus } : {}),
      ...(Number.isFinite(returnSkip) && returnSkip > 0 ? { skip: returnSkip } : {})
    };
    const permissions = this.auth.currentUserValue?.role?.permissions;
    this.canAssignPriceList = !!(permissions?.['manage_inventory'] || permissions?.['all']);
    if (this.canAssignPriceList) {
      this.priceListService.getPriceLists('SALE').subscribe({
        next: (lists) => { this.priceLists = lists.filter((list) => list.active); },
        error: () => { this.priceListLoadError = 'No se pudieron cargar las listas de precios.'; }
      });
    }
    this.id = this.route.snapshot.paramMap.get('id');
    if (this.id) {
      this.isEdit = true;
      this.loadClient(this.id);
    }
  }

  loadClient(id: string) {
    const request = ++this.loadRequest;
    this.isLoading = true;
    this.recordLoaded = false;
    this.loadError = '';
    this.clientService.getClient(id, true).subscribe({
      next: (client) => {
        if (request !== this.loadRequest || id !== this.id) return;
        // Ensure tags are handled correctly if they arrive as object
        this.form.patchValue(client);
        this.form.markAsPristine();
        this.recordLoaded = true;
        this.isLoading = false;
      },
      error: () => {
        if (request !== this.loadRequest || id !== this.id) return;
        this.isLoading = false;
        this.loadError = 'No se pudieron cargar los datos del cliente.';
      }
    });
  }

  retryLoad(): void { if (this.id) this.loadClient(this.id); }
  ngOnDestroy(): void { this.loadRequest++; }

  get isSaving(): boolean { return this.isLoading; }
  hasUnsavedChanges(): boolean { return this.form.dirty; }

  @HostListener('window:beforeunload', ['$event'])
  beforeUnload(event: BeforeUnloadEvent): void {
    if (this.form.dirty || this.isLoading) { event.preventDefault(); event.returnValue = ''; }
  }

  onSubmit() {
    if (this.isLoading || (this.isEdit && !this.recordLoaded)) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.isLoading = true;
    const clientData = this.normalizeClientPayload();

    const taxId = String(clientData.tax_id || '').trim().toLocaleLowerCase();
    const email = String(clientData.email || '').trim().toLocaleLowerCase();
    const lookups = [taxId, email].filter((value, index, values) => value && values.indexOf(value) === index);
    if (!this.isEdit && lookups.length) {
      forkJoin(lookups.map((q) => this.clientService.getClients({ q, limit: 100 }))).subscribe({
        next: (pages) => {
          const candidates = pages.flat().filter((candidate, index, all) =>
            all.findIndex((entry) => entry.id === candidate.id) === index && candidate.id !== this.id);
          const duplicate = candidates.find((candidate) =>
            (taxId && candidate.tax_id?.trim().toLocaleLowerCase() === taxId) ||
            (email && candidate.email?.trim().toLocaleLowerCase() === email)
          );
          if (!duplicate) {
            this.saveClient(clientData);
            return;
          }
          this.isLoading = false;
          this.swal.confirm('Posible cliente duplicado', `Ya existe “${duplicate.name}” con ese documento o correo. ¿Deseas crear otro registro?`)
            .then((result) => {
              if (!result.isConfirmed) return;
              this.isLoading = true;
              this.saveClient(clientData);
            });
        },
        error: () => {
          this.isLoading = false;
          this.swal.error('No se pudieron revisar posibles duplicados. Intenta de nuevo.');
        }
      });
      return;
    }
    this.saveClient(clientData);
  }

  private saveClient(clientData: Record<string, unknown>) {
    if (this.isEdit && this.id) {
      this.clientService.updateClient(this.id, clientData).subscribe({
        next: () => {
          this.isLoading = false;
          this.form.markAsPristine();
          this.swal.success('Cliente actualizado');
          this.router.navigate(['/clients'], { queryParams: this.returnQueryParams });
        },
        error: (err) => {
          console.error(err);
          this.swal.error(err?.error?.detail || 'Error al actualizar');
          this.isLoading = false;
        }
      });
    } else {
      this.clientService.createClient(clientData).subscribe({
        next: () => {
          this.isLoading = false;
          this.form.markAsPristine();
          this.swal.success('Cliente creado');
          this.router.navigate(['/clients'], { queryParams: this.returnQueryParams });
        },
        error: (err) => {
          console.error(err);
          this.swal.error(err?.error?.detail || 'Error al crear');
          this.isLoading = false;
        }
      });
    }
  }

  private normalizeClientPayload() {
    const raw = this.form.getRawValue();

    return {
      ...raw,
      name: raw.name?.trim(),
      tax_id: raw.tax_id?.trim() || null,
      email: raw.email?.trim() || null,
      phone: raw.phone?.trim() || null,
      address: raw.address?.trim() || null,
      notes: raw.notes?.trim() || null
    };
  }
}
