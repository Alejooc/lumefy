import { TestBed } from '@angular/core/testing';
import { ClientsModule } from '../clients-module';
import { ClientFormComponent } from './client-form';
import { ClientService } from '../client.service';
import { SweetAlertService } from '../../../theme/shared/services/sweet-alert.service';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';
import { AuthService } from '../../../core/services/auth.service';
import { PriceListService } from '../../../core/services/pricelist.service';

describe('ClientFormComponent', () => {
  const clientService = { getClients: vi.fn(() => of([])), createClient: vi.fn(() => of({ id: 'created' })), updateClient: vi.fn() };
  const swal = { confirm: vi.fn(() => Promise.resolve({ isConfirmed: false } as never)), success: vi.fn(), error: vi.fn() };
  const auth = { currentUserValue: { role: { permissions: {} as Record<string, boolean> } } };
  const priceLists = { getPriceLists: vi.fn(() => of([])) };

  beforeEach(async () => {
    clientService.getClients.mockReset().mockReturnValue(of([]));
    clientService.createClient.mockReset().mockReturnValue(of({ id: 'created' }));
    swal.confirm.mockReset().mockResolvedValue({ isConfirmed: false } as never);
    auth.currentUserValue.role.permissions = {};
    priceLists.getPriceLists.mockReset().mockReturnValue(of([]));
    await TestBed.configureTestingModule({
      imports: [ClientsModule, RouterTestingModule],
      providers: [
        { provide: ClientService, useValue: clientService },
        { provide: AuthService, useValue: auth },
        { provide: PriceListService, useValue: priceLists },
        { provide: SweetAlertService, useValue: swal }
      ]
    }).compileComponents();
  });

  it('is declared by the clients feature module', () => {
    expect(ClientFormComponent).toBeDefined();
  });

  it('warns about an exact tax ID duplicate and preserves the form when cancelled', async () => {
    clientService.getClients.mockReturnValue(of([{
      id: 'existing', name: 'Cliente anterior', tax_id: 'NIT-1', email: 'old@example.com'
    }] as never));
    const fixture = TestBed.createComponent(ClientFormComponent);
    fixture.detectChanges();
    fixture.componentInstance.form.patchValue({ name: 'Nuevo registro', tax_id: 'NIT-1' });

    fixture.componentInstance.onSubmit();
    await fixture.whenStable();

    expect(swal.confirm).toHaveBeenCalledWith('Posible cliente duplicado', expect.stringContaining('Cliente anterior'));
    expect(clientService.createClient).not.toHaveBeenCalled();
    expect(fixture.componentInstance.form.get('name')?.value).toBe('Nuevo registro');
  });

  it('loads the customer sales price list only for users with inventory permission', () => {
    auth.currentUserValue.role.permissions = { manage_inventory: true };
    priceLists.getPriceLists.mockReturnValue(of([{ id: 'retail', name: 'Minorista', currency: 'COP', active: true }] as never));
    const fixture = TestBed.createComponent(ClientFormComponent);
    fixture.detectChanges();

    expect(priceLists.getPriceLists).toHaveBeenCalledWith('SALE');
    expect(fixture.componentInstance.canAssignPriceList).toBe(true);
    expect(fixture.componentInstance.priceLists.map((list) => list.id)).toEqual(['retail']);
  });

  it('honors the backend administrator all-permissions shortcut for price lists', () => {
    auth.currentUserValue.role.permissions = { all: true };
    const fixture = TestBed.createComponent(ClientFormComponent);
    fixture.detectChanges();

    expect(priceLists.getPriceLists).toHaveBeenCalledWith('SALE');
    expect(fixture.componentInstance.canAssignPriceList).toBe(true);
  });
});
