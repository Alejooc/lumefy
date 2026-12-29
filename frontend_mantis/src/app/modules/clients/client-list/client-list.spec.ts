import { TestBed } from '@angular/core/testing';
import { ClientsModule } from '../clients-module';
import { ClientListComponent } from './client-list';
import { ClientService } from '../client.service';
import { of } from 'rxjs';
import { RouterTestingModule } from '@angular/router/testing';
import { AuthService } from '../../../core/services/auth.service';
import { Router } from '@angular/router';

describe('ClientListComponent', () => {
  const clientService = { getClients: vi.fn(() => of([])), deleteClient: vi.fn() };
  const auth = { currentUserValue: { role: { permissions: { manage_clients: true } } } };

  beforeEach(async () => {
    clientService.getClients.mockClear();
    auth.currentUserValue.role.permissions.manage_clients = true;
    await TestBed.configureTestingModule({
      imports: [ClientsModule, RouterTestingModule],
      providers: [
        { provide: ClientService, useValue: clientService },
        { provide: AuthService, useValue: auth }
      ]
    }).compileComponents();
  });

  it('is declared by the clients feature module', () => {
    expect(ClientListComponent).toBeDefined();
  });

  it('clears empty search and status filters without offering a duplicate creation action', () => {
    const fixture = TestBed.createComponent(ClientListComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.searchQuery = 'Ana';
    component.selectedStatus = 'inactive';
    component.pageSkip = 100;
    component.clearFilters();
    fixture.detectChanges();
    expect(clientService.getClients).toHaveBeenLastCalledWith({ skip: 0, limit: 100 }, true);
    expect(component.searchQuery).toBe('');
    expect(component.selectedStatus).toBe('');
    expect(fixture.nativeElement.textContent).not.toContain('Crear primer cliente');
  });

  it('requests the next and previous 100-client pages without losing filters', () => {
    const fixture = TestBed.createComponent(ClientListComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.searchQuery = 'Ana';
    component.selectedStatus = 'active';
    component.canLoadMore = true;

    component.nextPage();
    expect(clientService.getClients).toHaveBeenLastCalledWith({ q: 'Ana', status: 'active', skip: 100, limit: 100 }, true);
    expect(component.pageSkip).toBe(100);

    component.previousPage();
    expect(clientService.getClients).toHaveBeenLastCalledWith({ q: 'Ana', status: 'active', skip: 0, limit: 100 }, true);
    expect(component.pageSkip).toBe(0);
  });

  it('translates CRM states and exposes management actions only to client managers', () => {
    const fixture = TestBed.createComponent(ClientListComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    expect(component.statusLabel('active')).toBe('Activo');
    expect(component.statusLabel('inactive')).toBe('Inactivo');
    expect(component.statusLabel('prospective')).toBe('Prospecto');
    expect(component.statusLabel('at_risk')).toBe('En riesgo');
    expect(component.canManageClients).toBe(true);

    auth.currentUserValue.role.permissions.manage_clients = false;
    const readOnlyFixture = TestBed.createComponent(ClientListComponent);
    readOnlyFixture.detectChanges();
    expect(readOnlyFixture.componentInstance.canManageClients).toBe(false);
  });

  it('writes current filters and page to the URL before leaving the list', () => {
    const router = TestBed.inject(Router);
    const navigation = vi.spyOn(router, 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(ClientListComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.searchQuery = 'Ana';
    component.selectedStatus = 'active';
    component.pageSkip = 100;
    component.loadClients(false);

    expect(navigation).toHaveBeenCalledWith([], expect.objectContaining({
      queryParams: { q: 'Ana', status: 'active', skip: 100 }, replaceUrl: true
    }));
  });
});
