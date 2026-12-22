import { TestBed } from '@angular/core/testing';
import { ClientsModule } from '../clients-module';
import { ClientListComponent } from './client-list';
import { ClientService } from '../client.service';
import { of } from 'rxjs';
import { RouterTestingModule } from '@angular/router/testing';

describe('ClientListComponent', () => {
  const clientService = { getClients: vi.fn(() => of([])), deleteClient: vi.fn() };

  beforeEach(async () => {
    clientService.getClients.mockClear();
    await TestBed.configureTestingModule({
      imports: [ClientsModule, RouterTestingModule],
      providers: [{ provide: ClientService, useValue: clientService }]
    }).compileComponents();
  });

  it('is declared by the clients feature module', () => {
    expect(ClientListComponent).toBeDefined();
  });

  it('requests the next and previous 100-client pages without losing filters', () => {
    const fixture = TestBed.createComponent(ClientListComponent);
    fixture.detectChanges();
    const component = fixture.componentInstance;
    component.searchQuery = 'Ana';
    component.selectedStatus = 'active';
    component.canLoadMore = true;

    component.nextPage();
    expect(clientService.getClients).toHaveBeenLastCalledWith({ q: 'Ana', status: 'active', skip: 100, limit: 100 });
    expect(component.pageSkip).toBe(100);

    component.previousPage();
    expect(clientService.getClients).toHaveBeenLastCalledWith({ q: 'Ana', status: 'active', skip: 0, limit: 100 });
    expect(component.pageSkip).toBe(0);
  });
});
