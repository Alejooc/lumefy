import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PanelTableDirective } from './panel-table.directive';

@Component({
  imports: [PanelTableDirective],
  template: `<div class="table-responsive"><table appPanelTable="Pedidos">
    <thead><tr><th>Pedido</th><th scope="row">Estado</th></tr></thead>
    <tbody><tr><td>001</td><td>Abierto</td></tr></tbody>
  </table></div>`
})
class TableHost {}

describe('PanelTableDirective', () => {
  it('names the table and preserves explicit header scopes', () => {
    const fixture = TestBed.createComponent(TableHost);
    fixture.detectChanges();
    const table: HTMLTableElement = fixture.nativeElement.querySelector('table');
    expect(table.getAttribute('aria-label')).toBe('Pedidos');
    expect(table.querySelectorAll('th')[0].getAttribute('scope')).toBe('col');
    expect(table.querySelectorAll('th')[1].getAttribute('scope')).toBe('row');
    fixture.destroy();
  });
});
